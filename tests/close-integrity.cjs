'use strict';
// Raw closing-response regression, frozen to the actual collection time.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const nodeAssert=require('node:assert/strict');
let checks=0;
const assert=new Proxy(nodeAssert,{
  apply(target,receiver,args){checks++;return Reflect.apply(target,receiver,args);},
  get(target,key){const value=target[key];return typeof value==='function'?(...args)=>{checks++;return value(...args);}:value;}
});
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const latestFixtureName=fs.readdirSync(path.join(__dirname,'fixtures')).filter(name=>/^close-\d{4}-\d{2}-\d{2}\.json$/.test(name)).sort().at(-1);
const fixtureName=process.argv[2] || latestFixtureName;
assert(fixtureName,'A recorded close fixture is required');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures',fixtureName),'utf8'));
const clock=Date.parse(fixture.auditTime),RealDate=Date;
class AuditDate extends RealDate {
  constructor(...args){super(...(args.length?args:[clock]));}
  static now(){return clock;}
}
const storage=new Map();
const context=vm.createContext({Date:AuditDate,Intl,Map,Set,Math,console,setTimeout,clearTimeout,
  window:{},document:{getElementById:()=>null,createElement:()=>({remove(){}})},
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),
    removeItem:k=>storage.delete(k),key:i=>Array.from(storage.keys())[i]??null,get length(){return storage.size;}}});
const run=code=>vm.runInContext(code,context);
const value=code=>JSON.parse(run(`JSON.stringify(${code})`));
for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if(!/\bsrc=/.test(match[1])&&(match[2].includes('const STATIC_HIST_DATA')||match[2].includes('const patch =')))run(match[2]);
}
context.getStaticHistory=p=>run(`STATIC_HIST_DATA[${JSON.stringify(p.code)}]||[]`);
for(const file of ['quote-integrity.js','history-integrity.js','extended-quotes.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
run(html.slice(html.indexOf('const PORTFOLIO ='),html.indexOf('/* ============ 工具')));
run(html.slice(html.indexOf('const fmt ='),html.indexOf('function getFallbackNavLabel')));
run(html.slice(html.indexOf('function getFallbackNavLabel('),html.indexOf('// Quote validation')));
const selectionStart=html.indexOf('      const tx = txData[p.code];');
const selectionEnd=html.indexOf('      updateNavDisplay(p);',selectionStart);
assert(selectionStart>0&&selectionEnd>selectionStart);
run(`function selectNav(p,txData){${html.slice(selectionStart,selectionEnd)}return p;}`);
context.document.head={appendChild:script=>{
  for(const q of fixture.quotes)context.window['v_'+(q.code==='QQQM'?'us':q.code==='513390'?'sh':'sz')+q.code]=
    q.code==='QQQM'?fixture.rawUsQQQM:fixture.rawAshares[q.code];
  script.onload();
}};
let parsed;
context.capture=data=>{parsed=data;};
run(html.slice(html.indexOf('function fetchTencentQuotes('),html.indexOf('function fetchAll(')));
run('fetchTencentQuotes(PORTFOLIO,capture)');
assert.deepEqual(fixture.fixedTargets,['513390','159655','159501','QQQM']);
assert.deepEqual(value('ETF_TARGET_CODES'),fixture.fixedTargets);
assert.deepEqual(value('PORTFOLIO.map(p=>p.code)'),fixture.fixedTargets);
assert.deepEqual(Object.keys(parsed).sort(),[...fixture.fixedTargets].sort());
assert.match(value('PORTFOLIO.find(p=>p.code==="159501").name'),/嘉实.*纳指100/);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").isCompare'),true);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").totalVol'),0);
assert.deepEqual(value('PORTFOLIO.find(p=>p.code==="QQQM").trades'),[]);
assert.equal(run('PORTFOLIO.filter(p=>!p.isCompare).reduce((s,p)=>s+p.totalAmt,0)'),650099);
assert.equal(fixture.qqqmHistoryAudit.symbol,'QQQM');
assert.equal(fixture.qqqmHistoryAudit.currency,'USD');
assert.equal(fixture.qqqmHistoryAudit.date,fixture.expectedHistory.usLastDate);
assert(Math.abs(fixture.qqqmHistoryAudit.close-fixture.expectedHistory.usLastClose)<0.005);
for(const q of fixture.quotes) {
  storage.clear();
  const us=q.code==='QQQM',item=`{code:"${q.code}",isUsStock:${us}}`,raw=parsed[q.code];
  for(const [field,v] of [['f43',q.price],['f60',q.previousClose],['f46',q.open],['f44',q.high],['f45',q.low],['f47',q.volume]])assert.equal(raw[field],v);
  const cand=value(`createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent")`);
  assert.equal(cand.stale,false);
  assert.equal(cand.noTrades,false);
  assert.equal(cand.suspended,false);
  assert.equal(cand.sessionState,'closed');
  assert.equal(Number(cand.f170.toFixed(2)),q.changePercent);
  for(const field of ['f46','f44','f45'])assert.notEqual(run(`fmtMetric(${cand[field]},3)`),'--');
  const lastDate=us?fixture.expectedHistory.usLastDate:fixture.expectedHistory.ashareLastDate;
  const rows=value(`combineHistory(${item},[])`);
  assert.equal(rows.length,us?fixture.expectedHistory.usRows:fixture.expectedHistory.ashareRows);
  assert.deepEqual(rows.at(-1),[lastDate,q.price,null]);
  // QQQM 12/21 is ex-dividend: the adjusted quote reference is not the preceding raw close.
  if(us && lastDate==='2026-12-21') {
    assert.deepEqual(rows.at(-2),['2026-12-18',279.05,null]);
    assert.equal(q.previousClose,278.56);
  } else assert.equal(rows.at(-2)[1],q.previousClose);
  assert.equal(new Set(rows.map(r=>r[0])).size,rows.length);
  assert(rows.every(r=>r[1]>0));
  storage.set('etf-closes-v1-'+q.code,JSON.stringify([[lastDate,999,99]]));
  assert.deepEqual(value(`combineHistory(${item},[["${lastDate}",888,88]]).at(-1)`),rows.at(-1));
  assert.equal(run(`cls(${q.changePercent})`),q.changePercent>0?'up':q.changePercent<0?'down':'flat');
  assert.equal(run('cls(0)'),'flat');assert.equal(run('cls(1)'),'up');
  assert.equal(run(`arrow(${q.changePercent})`),q.changePercent>0?'▲ ':q.changePercent<0?'▼ ':'');
  const selected=value(`selectNav(${item},{"${q.code}":${JSON.stringify(raw)}})`);
  if(us) {
    assert.equal(raw.iopv,null);
    assert.equal(selected.navIsLatest,false);
    assert.equal(selected.navIsCloseIopv,false);
    assert.equal(selected.navIsHaltIopv,false);
    assert(rows.every(r=>r[2]===null));
    assert.equal(run(`readIopvArchive(${item}).length`),0);
    // The code alone must protect a caller missing isUsStock.
    assert.equal(run('readIopvArchive({code:"QQQM"}).length'),0);
    assert.equal(run(`combineHistory(${item},[]).some(r=>r[0]==="${fixture.expectedHistory.ashareLastDate}")`),false);
    continue;
  }
  assert.equal(raw.iopv,q.iopv);
  const sina=fixture.sinaCrossChecks[q.code],daily=fixture.tencentDailyCrossChecks[q.code];
  assert.equal(sina.date,lastDate);assert.equal(sina.close,q.price);
  if(Array.isArray(daily)) {
    assert.equal(daily[0],lastDate);assert.equal(daily[2],q.price);
  } else {
    assert.equal(daily.status,'unavailable');
    assert.match(daily.source,new RegExp((q.code==='513390'?'sh':'sz')+q.code));
    assert.equal(typeof daily.error,'string');assert(daily.error.length>0);
  }
  for(const field of ['open','high','low','previousClose'])assert.equal(sina[field],q[field]);
  assert.equal(selected.nav,q.iopv);
  assert.equal(selected.navIsCloseIopv,true);
  assert.equal(selected.navIsLatest,false);
  assert.equal(selected.navIsHaltIopv,false);
  assert.equal(selected.navFallbackDate,q.quoteTime);
  assert.equal(((q.price/q.iopv-1)*100).toFixed(2),q.premium);
  const archived=value(`getArchivedCloseIopv(${item},"${lastDate}")`);
  assert.deepEqual(archived,[q.quoteTime,q.price,q.iopv]);
  assert(clock-Date.parse(q.quoteTime.replace(' ','T')+'+08:00')<180000);
  const fallback=value(`selectNav(${item},{})`);
  assert.equal(fallback.nav,q.iopv);assert.equal(fallback.navIsCloseIopv,true);
  assert.equal(fallback.navIsLatest,false);assert.equal(fallback.navFallbackDate,q.quoteTime);
  // Snapshot-window check: the 12/11 fixture recorded 12/09 as then-latest; that row stays a fact,
  // but the chart reference uses the newest dated NAV at or before this bar, never the global tail.
  const recorded=fixture.publishedNav[q.code];
  const navRows=value(`getStaticPublishedNavRows("${q.code}")`);
  assert.deepEqual(navRows.find(row=>row[0]===recorded.date),[recorded.date,recorded.nav]);
  const asOf=navRows.filter(row=>row[0]<=lastDate).at(-1);
  // Even the latest close fixture is immutable: later disclosures may extend the retrospective curve.
  assert(asOf[0]>=recorded.date&&asOf[0]<=lastDate);assert(asOf[1]>0);
  const ref=value(`buildHistoricalReferenceRows(combineHistory(${item},[]),getStaticPublishedNavRows("${q.code}")).at(-1)`);
  assert(Math.abs(ref[2]-(q.price/asOf[1]-1)*100)<1e-9);
  // Separate provenance, not necessarily separate valuation dates: later NAV disclosures can share T.
  assert(asOf[0] <= archived[0].slice(0,10));
  assert.equal(archived[2], q.iopv);
  const referenceTag=run(`navTag({code:"${q.code}",nav:${asOf[1]},navDate:"${asOf[0]}"})`);
  assert.match(referenceTag,/历史参考/);
  assert.doesNotMatch(referenceTag,/收盘IOPV|实时IOPV/);
  assert.match(run(`navTag(${JSON.stringify(selected)})`),/收盘IOPV/);
  storage.set('etf-iopv-v1-'+q.code,JSON.stringify([[`${lastDate} 15:20:00`,999,9,{source:'tencent-iopv-v2',navTime:`${lastDate} 15:20:00`,collectedAt:`${lastDate}T07:20:01Z`}]]));
  assert.deepEqual(value(`getArchivedCloseIopv(${item},"${lastDate}",new Date("${lastDate}T07:21:00Z"))`),archived);
  const noTrade=value(`createQuoteCandidate(${item},${JSON.stringify({...raw,f46:0,f44:0,f45:0,f47:0,f48:0})},"tencent")`);
  assert.equal(noTrade.noTrades,true);
  for(const field of ['f46','f44','f45'])assert.equal(run(`fmtMetric(${noTrade[field]},3)`),'--');
}
storage.clear();
// Fetching only one K-line must not fabricate previous close or a flat day.
run(html.slice(html.indexOf('function fetchFallbackData('),html.indexOf('// 移除 fetchNavFromPingzhong')));
let fallbackPayload;
context.captureFallback=data=>{fallbackPayload=data;};
function checkFallback(data, item={code:'513390',secid:'1.513390'}) {
  context.document.head.appendChild=script=>{
    const request=new URL(script.src);
    assert.equal(request.searchParams.get('fqt'),'0','Fallback OHLC must remain unadjusted actual own prices');
    assert.equal(request.searchParams.get('secid'),item.secid);
    const callback=request.searchParams.get('cb');
    context.window[callback]({data});
  };
  run(`fetchFallbackData(${JSON.stringify(item)},captureFallback)`);
  return fallbackPayload.data;
}
const loneBar='2026-12-11,2.240,2.244,2.258,2.229,549771';
for(const preKPrice of [undefined,null,0,'-',-1]) {
  const raw=checkFallback({klines:[loneBar],preKPrice});
  assert.equal(raw.f60,null);assert.equal(raw.f170,null);
  assert.equal(run(`fmt(${JSON.stringify(raw.f60)})`),'--');
}
const explicitPrevious=checkFallback({klines:[loneBar],preKPrice:'2.312'});
assert.equal(explicitPrevious.f60,2.312);
assert.equal(Number(explicitPrevious.f170.toFixed(2)),-2.94);
const twoBars=checkFallback({klines:['2026-12-10,2.311,2.312,2.322,2.308,297890',loneBar]});
assert.equal(twoBars.f60,2.312);
assert.equal(Number(twoBars.f170.toFixed(2)),-2.94);
const ownFallback=checkFallback({klines:[
  '2026-12-22,276,275.61,277,274,2000000',
  '2026-12-23,275.07,278.89,279.08,274.42,2241223'
]},{code:'QQQM',secid:'105.QQQM',isUsStock:true});
assert.equal(ownFallback.f43,278.89);
assert.equal(ownFallback.f60,275.61);
assert.equal(ownFallback.f46,275.07);
assert.equal(ownFallback.f44,279.08);
assert.equal(ownFallback.f45,274.42);
assert.equal(ownFallback.iopv,undefined);
// Close IOPV gets a non-realtime color and explicit valuation-time uncertainty.
run(html.slice(html.indexOf('function getFallbackNavLabel('),html.indexOf('// Quote validation')));
assert.match(run('navTag({code:"513390",nav:1.9476,navIsCloseIopv:true})'),/color:var\(--cyan\)/);
assert.match(run('navTag({code:"513390",nav:1.9476,navIsLatest:true})'),/color:var\(--live\)/);
assert.match(run('quoteNote({code:"513390",navIsCloseIopv:true},{sessionState:"closed",quoteTime:"2026-12-11 15:09:12"})'),/IOPV独立估值时点未提供/);
console.log(`PASS: ${fixtureName} — ${checks} assertions; ${fixture.expectedHistory.ashareRows} A-share closes, ${fixture.expectedHistory.usRows} QQQM own closes, raw IOPV provenance, dated NAV separation, poisoned cache, holdings, OHLC, sign colors and missing-previous-close fallback`);
