'use strict';
// Read-only source capture; never infer a disclosed NAV or replace a US symbol.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process');
const fixedTargets=['513390','159655','159501','QQQM'];
const fetchText=(url,referer)=>execFileSync('curl',['-fsSL','--max-time','25','-H','User-Agent: Mozilla/5.0',...(referer?['-H','Referer: '+referer]:[]),url]);
const checkedAt=new Date().toISOString();
const source='https://qt.gtimg.cn/q=sh513390,sz159655,sz159501,usQQQM';
const raw=new TextDecoder('gb18030').decode(fetchText(source));
const quotes=[],rawAshares={},publishedNav={},navResponses={};let rawUsQQQM;
for(const code of fixedTargets){
 const us=code==='QQQM',symbol=(us?'us':code==='513390'?'sh':'sz')+code;
 const match=raw.match(new RegExp('v_'+symbol+'="([^"]+)"'));assert(match,'Missing '+symbol);
 const body=match[1],a=body.split('~');assert.equal(a[2],us?'QQQM.OQ':code);
 if(us)rawUsQQQM=body;else rawAshares[code]=body;
 const quoteTime=us?a[30]:a[30].replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/,'$1-$2-$3 $4:$5:$6');
 quotes.push({code,price:+a[3],previousClose:+a[4],open:+a[5],high:+a[33],low:+a[34],volume:+a[6],status:a[40].trim(),quoteTime,iopv:us?null:+a[78]});
 if(!us){
  const url='https://api.fund.eastmoney.com/f10/lsjz?fundCode='+code+'&pageIndex=1&pageSize=5';
  const data=JSON.parse(fetchText(url,'https://fundf10.eastmoney.com/').toString());assert.equal(data.ErrCode,0);
  navResponses[code]={source:url,rows:data.Data.LSJZList.map(r=>({date:r.FSRQ,nav:+r.DWJZ}))};
  publishedNav[code]=navResponses[code].rows[0];assert(publishedNav[code].nav>0);
 }
}
const historySource='https://query1.finance.yahoo.com/v8/finance/chart/QQQM?range=1y&interval=1d';
const data=JSON.parse(fetchText(historySource).toString()).chart.result[0];assert.equal(data.meta.symbol,'QQQM');assert.equal(data.meta.currency,'USD');
const i=data.timestamp.length-1,qqqmHistoryAudit={source:historySource,symbol:data.meta.symbol,currency:data.meta.currency,date:new Date(data.timestamp[i]*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'}),close:data.indicators.quote[0].close[i]};
const us=quotes.at(-1);assert.equal(qqqmHistoryAudit.date,us.quoteTime.slice(0,10));assert(Math.abs(qqqmHistoryAudit.close-us.price)<0.005);
const date=new Date(checkedAt).toLocaleDateString('en-CA',{timeZone:'Asia/Shanghai'});
const fixture={checkedAt,source,fixedTargets,quotes,rawAshares,rawUsQQQM,publishedNav,navResponses,qqqmHistoryAudit};
const output=path.join(__dirname,'../tests/fixtures/morning-'+date+'.json');
fs.writeFileSync(output,JSON.stringify(fixture,null,2)+'\n');
console.log(JSON.stringify({output,checkedAt,quotes,publishedNav,qqqmHistoryAudit},null,2));
