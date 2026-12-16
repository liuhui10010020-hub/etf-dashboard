'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..');
const html = fs.readFileSync(path.join(root,'index.html'),'utf8');
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/morning-2026-12-11.json'),'utf8'));
const checked = Date.parse(fixture.checkedAt);
class FixedDate extends Date {
  constructor(...args) { super(...(args.length ? args : [checked])); }
  static now() { return checked; }
}
const storage = new Map();
const timers = new Map();
let timerId = 0;
const logs = [];
const ctx = vm.createContext({console:{log(){},warn(){},error(...args){logs.push(args);}},Date:FixedDate,Intl,Map,Set,
  window:{},document:{getElementById:()=>null},fmt:(n,d)=>Number(n).toFixed(d),
  setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k),
    key:i=>Array.from(storage.keys())[i]??null,get length(){return storage.size;}}});
const run = code => vm.runInContext(code,ctx);
const json = code => JSON.parse(run(`JSON.stringify(${code})`));
for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if(/\bsrc=/.test(match[1])) continue;
  new vm.Script(match[2]);
  if(match[2].includes('const STATIC_HIST_DATA') || match[2].includes('const patch =')) run(match[2]);
}
for(const file of ['quote-integrity.js','history-integrity.js']) run(fs.readFileSync(path.join(root,file),'utf8'));
ctx.getStaticHistory = item => json(`STATIC_HIST_DATA[${JSON.stringify(item.code)}] || []`);
run(html.slice(html.indexOf('const PORTFOLIO ='),html.indexOf('/* ============ 工具')));
assert.deepEqual(json('ETF_TARGET_CODES'),fixture.fixedTargets);
assert.deepEqual(json('PORTFOLIO.map(p=>p.code)'),fixture.fixedTargets);
assert.equal(run('PORTFOLIO.filter(p=>!p.isCompare).reduce((sum,p)=>sum+p.totalAmt,0)'),650099);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").totalVol'),0);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").isCompare'),true);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").isUsStock'),true);
assert.equal(storage.size,0);
for(const q of fixture.quotes) {
  const item = `{code:"${q.code}",isUsStock:${q.code==='QQQM'}}`;
  const rows = json(`combineHistory(${item},[])`);
  assert.equal(rows.length,q.code==='QQQM'?fixture.expectedHistory.usRows:fixture.expectedHistory.ashareRows);
  assert.equal(rows.at(-1)[0],q.code==='QQQM'?fixture.expectedHistory.usLastDate:fixture.expectedHistory.ashareLastDate);
  assert.equal(new Set(rows.map(row=>row[0])).size,rows.length);
  assert(rows.every(row=>row[1]>0));
  // The last completed A-share session (2026-12-10) must keep its verified close, not today's halt price.
  if(q.code!=='QQQM') assert.equal(rows.at(-1)[1],{'513390':2.312,'159655':1.948,'159501':1.986}[q.code]);
  if(q.code==='QQQM') {
    assert.equal(rows.at(-1)[0],run('getExpectedUsCloseDate()'));
    assert.equal(rows.at(-1)[1],q.price);
    assert(rows.every(row=>row[2]===null));
    assert.deepEqual(json('combineHistory({code:"QQQM"},[])'),rows);
    assert.equal(run('getMarketDate({code:"QQQM"})'),fixture.expectedHistory.usMarketDate);
    assert.equal(run('getSessionCloseMinutes({code:"QQQM"},"2026-11-27")'),780);
    assert.equal(run('readIopvArchive({code:"QQQM"}).length'),0);
    assert.equal(run('isIopvCurrent({code:"QQQM"},1,"2026-12-03 10:14:00")'),false);
    storage.set('etf-closes-v1-QQQM','[["2026-12-02",999,99]]');
    assert.deepEqual(json('combineHistory({code:"QQQM"},[["2026-12-02",888,88]])'),rows);
    storage.clear();
  } else {
    // The 12/11 morning fixture recorded 12/09 as the then-latest disclosed NAV; keep that fact,
    // but this bar's reference uses the newest dated NAV at or before the bar date.
    const recorded = fixture.publishedNav[q.code];
    const navRows = json(`getStaticPublishedNavRows("${q.code}")`);
    assert.deepEqual(navRows.find(row=>row[0]===recorded.date),[recorded.date,recorded.nav]);
    const asOf = navRows.filter(row=>row[0]<=rows.at(-1)[0]).at(-1);
    const snapshot = json(`getLatestStaticNavSnapshot("${q.code}")`);
    assert.equal(snapshot.date,navRows.at(-1)[0]);
    assert.equal(snapshot.nav,navRows.at(-1)[1]);
    const refs = json(`buildHistoricalReferenceRows(combineHistory(${item},[]),getStaticPublishedNavRows("${q.code}"))`);
    assert(Math.abs(refs.at(-1)[2]-(rows.at(-1)[1]/asOf[1]-1)*100)<1e-9);
    assert.equal(run(`isIopvCurrent(${item},${recorded.nav},"${recorded.date}")`),false);
    const raw = {f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,status:q.status,quoteTime:q.quoteTime};
    const quote = json(`createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent")`);
    assert.equal(quote.quoteTime,q.quoteTime);
    assert.equal(quote.source,'tencent');
    assert.equal(run(`recordCompletedClose(${item},${JSON.stringify(quote)})`),false);
  }
}
// A missing summary cache must use dated NAV, never a NAV inferred from stale static ratios.
run('delete PUBLISHED_NAV_CACHE["513390"]');
assert.deepEqual(json('getLatestStaticNavSnapshot("513390").nav'),json('getStaticPublishedNavRows("513390").at(-1)[1]'));
run('var savedDated=DATED_PUBLISHED_NAV_CACHE["513390"]; DATED_PUBLISHED_NAV_CACHE["513390"]=[]');
assert.equal(run('getLatestStaticNavSnapshot("513390")'),null);
run('DATED_PUBLISHED_NAV_CACHE["513390"]=savedDated');
assert.equal(run('getLatestStaticNavSnapshot("QQQM")'),null);
assert.equal(run('getLatestStaticNavSnapshot("159941")'),null);
// Unproven legacy/corrupt local rows can never supply closing IOPV.
storage.set('etf-iopv-v1-513390','[["2026-11-13 15:20:00",2.435,1.1111],["2026-11-13 15:21:00",2.435,1.1111,{"source":"tencent-iopv-v2"}]]');
assert.equal(run('getArchivedCloseIopv({code:"513390"},"2026-11-13")'),null);
storage.clear();
// New browser observations carry explicit source and collection time, not merely a ratio.
run('recordIopv({code:"513390",nav:2.0973,navIsCloseIopv:true,navFallbackDate:"2026-11-13 15:20:00"},{f43:2.435,quoteTime:"2026-11-13 15:20:00"},new Date("2026-11-13T07:21:00Z"))');
const sampled = json('getArchivedCloseIopv({code:"513390"},"2026-11-13")');
assert.deepEqual(sampled.slice(0,3),['2026-11-13 15:20:00',2.435,2.0973]);
assert.equal(sampled[3].source,'tencent-iopv-v2');
storage.clear();
// The real Tencent US payload is parsed as QQQM (not QQQ), with its own OHLC and no IOPV.
run(html.slice(html.indexOf('function fetchTencentQuotes('),html.indexOf('function fetchAll(')));
ctx.document.createElement=()=>({remove(){}});
ctx.document.head={appendChild:script=>{ctx.window.v_usQQQM=fixture.rawUsQQQM;script.onload();}};
let parsed;
ctx.capture = data => {parsed=data;};
run('fetchTencentQuotes([{code:"QQQM",market:"US",isUsStock:true}],capture)');
const usFixture = fixture.quotes.find(q=>q.code==='QQQM');
assert.equal(parsed.QQQM.f43,usFixture.price);
assert.equal(parsed.QQQM.f60,usFixture.previousClose);
assert.equal(parsed.QQQM.f46,usFixture.open);
assert.equal(parsed.QQQM.f44,usFixture.high);
assert.equal(parsed.QQQM.f45,usFixture.low);
assert.equal(parsed.QQQM.iopv,null);
assert.equal(parsed.QQQM.quoteTime,usFixture.quoteTime);
ctx.document.head={appendChild:script=>script.onload()};
run('fetchTencentQuotes([{code:"QQQM",market:"US",isUsStock:true}],capture)');
assert.deepEqual(JSON.parse(JSON.stringify(parsed)),{}); // Empty response must not reuse window.v_usQQQM.
ctx.document.head={appendChild:script=>{ctx.window.v_usQQQM=fixture.rawUsQQQM.replace('QQQM.OQ','QQQ.OQ');script.onload();}};
run('fetchTencentQuotes([{code:"QQQM",market:"US",isUsStock:true}],capture)');
assert.deepEqual(JSON.parse(JSON.stringify(parsed)),{});
assert.equal(timers.size,0);
// Refresh errors must be counted in finally; they cannot latch fetching=true forever.
run(html.slice(html.indexOf('function fetchAll('),html.indexOf('function parseTradeDate(')));
const dom = new Map();
ctx.$=selector=>{if(!dom.has(selector))dom.set(selector,{textContent:'',classList:{add(){}}});return dom.get(selector);};
ctx.FIELDS='';ctx.fetching=false;ctx.liveData={};ctx.updateNavDisplay=()=>{};ctx.applySummary=()=>{};ctx.updateLiveStatus=()=>{};
const normalized = Object.fromEntries(fixture.quotes.map(q=>[q.code,{f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,status:q.status,quoteTime:q.quoteTime,iopv:q.iopv}]));
ctx.fetchTencent=(_items,cb)=>cb(normalized);
ctx.emJsonp=(_secid,_fields,cb)=>cb(null);
ctx.fetchFallbackData=(_item,cb)=>cb(null);
ctx.applyLive=(item,quote)=>{if(item.code==='159655')throw new Error('Injected render failure');ctx.liveData[item.code]=quote;};
run('fetchAll()');
assert.equal(ctx.fetching,false);
assert.equal(timers.size,0);
assert(logs.some(args=>String(args[0]).includes('Quote render failed')));
let attempts=0;
ctx.fetchTencent=()=>{attempts++;};
run('fetchAll()');
assert.equal(ctx.fetching,true);
assert.equal(attempts,1);
const stalled=Array.from(timers.values()).find(timer=>timer.ms===20000);
assert(stalled);
stalled.fn();timers.clear();
assert.equal(ctx.fetching,false);
assert.match(ctx.$('#liveTxt').textContent,/参考报价.*自动重试/);
run('fetchAll()');
assert.equal(attempts,2);
timers.clear();
console.log('PASS: morning cold-start, fixed targets, dated NAV, IOPV provenance, real parser, refresh recovery');

// A-share field offsets are checked against real raw responses, not pre-normalized mocks.
const aItems=fixture.quotes.filter(q=>q.code!=='QQQM');
ctx.document.head={appendChild:script=>{
  for(const q of aItems) ctx.window['v_'+(q.code==='513390'?'sh':'sz')+q.code]=fixture.rawAshares[q.code];
  script.onload();
}};
run('fetchTencentQuotes([{code:"513390",market:"SH"},{code:"159655",market:"SZ"},{code:"159501",market:"SZ"}],capture)');
for(const q of aItems) {
  const raw=parsed[q.code];
  assert.equal(raw.f43,q.price);
  assert.equal(raw.f60,q.previousClose);
  assert.equal(raw.f47,q.volume);
  assert.equal(typeof raw.status,'string');
  assert(Number.isFinite(raw.iopv));
  assert('f48' in raw);
  const candidate=json(`createQuoteCandidate({code:"${q.code}"},${JSON.stringify(raw)},"tencent")`);
  assert.equal(candidate.source,'tencent');
}
assert.equal(timers.size,0);
console.log('PASS: three real A-share raw payloads — status offset, IOPV offset, amount units, OHLC and freshness');

// A checked unit NAV cannot be silently replaced by a conflicting remote value.
(async()=>{
  ctx.renderStaticHistory=()=>true;
  ctx.renderChart=(_item,rows)=>{ctx.capturedRows=rows;};
  ctx.loadOfficialNavHistory=()=>Promise.resolve([
    ['2026-12-03',2.0694],['2026-12-04',2.0000],
    ['2026-12-05',2.2],['2026-12-14',2.3],['bad-date',2.4],['2026-12-08',2.0011]
  ]);
  const item={code:'513390'};
  ctx.auditItem=item;
  await run('loadHistoryAndRender(auditItem)');
  const dated=JSON.parse(JSON.stringify(item.officialNavRows));
  assert.equal(dated.find(row=>row[0]==='2026-12-04')[1],2.0161);
  // Verified dated rows win over remote conflicts; the tail is the newest verified valuation date,
  // so a later capture can extend the table without rewriting this fixture's recorded observation.
  const verifiedTail=json('getStaticPublishedNavRows("513390").at(-1)');
  assert.equal(dated.at(-1)[0],verifiedTail[0]);
  assert.equal(dated.at(-1)[1],verifiedTail[1]);
  assert(!dated.some(row=>['2026-12-05','bad-date'].includes(row[0])));
  // 12/14 is now independently verified; reject the injected remote value, not the legitimate date.
  const verifiedDecember14=json('getStaticPublishedNavRows("513390").find(row=>row[0]==="2026-12-14")');
  assert.equal(dated.find(row=>row[0]==='2026-12-14')?.[1],verifiedDecember14?.[1]);
  assert(!dated.some(row=>row[0]==='2026-12-14'&&row[1]===2.3));
  assert.equal(ctx.capturedRows.at(-1)[0],fixture.expectedHistory.ashareLastDate);
  console.log('PASS: remote NAV conflict, non-trading date and future date cannot overwrite verified references');
})().catch(error=>{console.error(error);process.exitCode=1;});
