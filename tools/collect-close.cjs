'use strict';
// Capture actual public responses; never manufacture an undisclosed NAV or IOPV.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const targets=['513390','159655','159501','QQQM'];
function fetchText(url,referer){return execFileSync('curl',['-fsSL','--max-time','25',...(referer?['-H','Referer: '+referer]:[]),url],{encoding:'buffer'});}
const txUrl='https://qt.gtimg.cn/q=sh513390,sz159655,sz159501,usQQQM';
const rawText=new TextDecoder('gb18030').decode(fetchText(txUrl));
const auditTime=new Date().toISOString(),date=new Date(auditTime).toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
const rawAshares={},quotes=[];let rawUsQQQM;
for(const code of targets){
 const market=code==='QQQM'?'us':code==='513390'?'sh':'sz';
 const match=rawText.match(new RegExp('v_'+market+code+'="([^"]+)"'));
 if(!match)throw Error('Missing raw '+code);
 const raw=match[1],a=raw.split('~'),us=code==='QQQM';
 if((us && a[2]!=='QQQM.OQ') || (!us && a[2]!==code))
  throw Error(us?'QQQM own completed regular close required':'Unexpected A-share identity '+code);
 if(us)rawUsQQQM=raw;else rawAshares[code]=raw;
 const quoteTime=us?a[30]:a[30].replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/,'$1-$2-$3 $4:$5:$6');
 const iopv=us?null:Number(a[78]);
 if(!us && (a[40].trim()==='S' || ![a[5],a[33],a[34],a[6]].every(v=>Number(v)>0))) throw Error('Suspended/no-trade response cannot become a completed close '+code);
 if(!us && (Number(a[30].slice(8,12))>1535)) throw Error('Outside closing IOPV window '+code);
 quotes.push({code,price:Number(a[3]),previousClose:Number(a[4]),open:Number(a[5]),high:Number(a[33]),low:Number(a[34]),volume:Number(a[6]),status:a[40].trim(),quoteTime,sessionState:'closed',changePercent:Number(a[32]),iopv,premium:us?null:((Number(a[3])/iopv-1)*100).toFixed(2)});
}
const sinaRaw=new TextDecoder('gb18030').decode(fetchText('https://hq.sinajs.cn/list=sh513390,sz159655,sz159501','https://finance.sina.com.cn/'));
const sinaCrossChecks={},tencentDailyCrossChecks={},publishedNav={},navResponses={};
for(const code of targets.filter(c=>c!=='QQQM')){
 const symbol=(code==='513390'?'sh':'sz')+code;
 const a=sinaRaw.match(new RegExp('hq_str_'+symbol+'="([^"]+)"'))[1].split(',');
 sinaCrossChecks[code]={date:a[30],open:Number(a[1]),previousClose:Number(a[2]),close:Number(a[3]),high:Number(a[4]),low:Number(a[5])};
 const dailyUrl='https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param='+symbol+',day,,,5,';
 try {
  const daily=JSON.parse(fetchText(dailyUrl).toString()).data[symbol];
  // Compare raw exchange prices only; adjusted bars are not actual closing prints.
  const rows=daily.day;
  if(!rows?.length)throw Error('No unadjusted daily rows');
  tencentDailyCrossChecks[code]=rows.at(-1).slice(0,5).map((v,i)=>i?Number(v):v);
 }catch(e){
  // The independent Sina response remains mandatory; never invent a third-source bar.
  tencentDailyCrossChecks[code]={status:'unavailable',source:dailyUrl,error:e.message};
 }
 const url='https://api.fund.eastmoney.com/f10/lsjz?fundCode='+code+'&pageIndex=1&pageSize=5';
 try {
  const nav=JSON.parse(fetchText(url,'https://fundf10.eastmoney.com/').toString());
  const rows=nav.Data?.LSJZList;
  if(!rows?.length)throw Error('No disclosed NAV');
  navResponses[code]=rows.map(r=>({date:r.FSRQ,nav:Number(r.DWJZ)}));
  publishedNav[code]=navResponses[code][0];
 }catch(e){navResponses[code]={status:'unavailable',error:e.message};}
}
const historySource='https://query1.finance.yahoo.com/v8/finance/chart/QQQM?range=5d&interval=1d';
let historyData,historyError;
try{historyData=JSON.parse(fetchText(historySource).toString()).chart.result[0];}
catch(e){historyError=e.message;}
const qqqmHistoryAudit=require('./qqqm-audit.cjs')(historyData,quotes.find(q=>q.code==='QQQM'),
 {source:historySource,fallbackSource:txUrl,error:historyError});
const vm=require('node:vm'),clock=Date.parse(auditTime);
class CaptureDate extends Date {constructor(...args){super(...(args.length?args:[clock]));} static now(){return clock;}}
const context=vm.createContext({Date:CaptureDate,Intl,Map,Set,window:{},document:{getElementById:()=>null},localStorage:{getItem:()=>null},console});
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8'),run=code=>vm.runInContext(code,context);
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))if(!/\bsrc=/.test(m[1])&&(m[2].includes('const STATIC_HIST_DATA')||m[2].includes('const patch =')))run(m[2]);
context.getStaticHistory=p=>run(`STATIC_HIST_DATA[${JSON.stringify(p.code)}]||[]`);
for(const file of ['quote-integrity.js','history-integrity.js'])run(fs.readFileSync(path.join(__dirname,'..',file),'utf8'));
const counts=Object.fromEntries(quotes.map(q=>[q.code,run(`combineHistory({code:${JSON.stringify(q.code)},isUsStock:${q.code==='QQQM'}},[[${JSON.stringify(q.quoteTime.slice(0,10))},${q.price}]]).length`)]));
const output={auditTime,source:'腾讯 qt.gtimg.cn 收盘后实采响应；IOPV为原始字段78，无独立估值时间。新浪独立交叉核对A股OHLC与昨收；腾讯日K如不可用则逐项记载，不伪造交叉验证。QQQM自身最近常规收盘。',fixedTargets:targets,quotes,publishedNav,navResponses,rawAshares,rawUsQQQM,sinaCrossChecks,tencentDailyCrossChecks,qqqmHistoryAudit,expectedHistory:{ashareRows:counts['513390'],ashareLastDate:date,usRows:counts.QQQM,usLastDate:quotes.at(-1).quoteTime.slice(0,10),usLastClose:quotes.at(-1).price}};
for(const q of quotes.filter(q=>q.code!=='QQQM')){
 const sina=sinaCrossChecks[q.code],daily=tencentDailyCrossChecks[q.code];
 if(q.quoteTime.slice(0,10)!==date||q.quoteTime.slice(11,16)<'15:00'||sina.date!==date)throw Error('Date mismatch '+q.code);
 if(q.price!==sina.close||!(q.iopv>0)||!(q.volume>0))throw Error('Invalid close '+q.code);
 for(const field of ['open','high','low','previousClose'])if(q[field]!==sina[field])throw Error('OHLC mismatch '+q.code+' '+field);
 if(Array.isArray(daily)&&(daily[0]!==date||q.price!==daily[2]))throw Error('Daily mismatch '+q.code);
}
const usQuote=quotes.find(q=>q.code==='QQQM');
if(rawUsQQQM.split('~')[2]!=='QQQM.OQ'||usQuote.quoteTime.slice(0,10)!==run('getExpectedUsCloseDate()')||!(usQuote.volume>0))throw Error('QQQM own completed regular close required');
if(qqqmHistoryAudit.symbol!=='QQQM'||qqqmHistoryAudit.currency!=='USD'||qqqmHistoryAudit.date!==usQuote.quoteTime.slice(0,10)||Math.abs(qqqmHistoryAudit.close-usQuote.price)>=0.005)throw Error('QQQM history cross-check mismatch');
// Raw evidence is append-only: an accidental second patrol must not overwrite a recorded response.
fs.writeFileSync(path.join(__dirname,'../tests/fixtures/close-'+date+'.json'),JSON.stringify(output,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({auditTime,quotes,publishedNav,navResponses,qqqmHistoryAudit},null,2));
