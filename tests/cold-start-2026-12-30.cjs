'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),f=require('./fixtures/morning-2026-12-30.json');
const close=require('./fixtures/close-2026-12-29.json');
const clock=Date.parse(f.checkedAt);class Clock extends Date{constructor(...a){super(...(a.length?a:[clock]));}static now(){return clock;}}
const storage=new Map(),ctx=vm.createContext({Date:Clock,Intl,Map,Set,console,window:{},document:{getElementById:()=>null},setTimeout:()=>1,clearTimeout:()=>{},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
const run=c=>vm.runInContext(c,ctx),json=c=>JSON.parse(run('JSON.stringify('+c+')'));
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))if(!/\bsrc=/.test(m[1])&&(m[2].includes('const STATIC_HIST_DATA')||m[2].includes('const patch =')))run(m[2]);
for(const file of ['quote-integrity.js','history-integrity.js','extended-quotes.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
ctx.getStaticHistory=p=>json('STATIC_HIST_DATA['+JSON.stringify(p.code)+']||[]');
run(html.slice(html.indexOf('const PORTFOLIO ='),html.indexOf('/* ============ 工具')));
run(html.slice(html.indexOf('const fmt ='),html.indexOf('function getFallbackNavLabel')));
const start=html.indexOf('      const tx = txData[p.code];'),end=html.indexOf('      updateNavDisplay(p);',start);
run('function selectNav(p,txData){'+html.slice(start,end)+'return p;}');
run(html.slice(html.indexOf('function fetchTencentQuotes('),html.indexOf('function fetchAll(')));
assert.deepEqual(json('ETF_TARGET_CODES'),['513390','159655','159501','QQQM']);
assert.deepEqual(json('PORTFOLIO.map(p=>p.code)'),f.fixedTargets);
assert.equal(run('PORTFOLIO.filter(p=>!p.isCompare).reduce((s,p)=>s+p.totalAmt,0)'),650099);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").totalVol'),0);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").isCompare'),true);
assert.match(run('PORTFOLIO.find(p=>p.code==="159501").name'),/嘉实.*纳指100/);
ctx.document.createElement=()=>({remove(){}});
ctx.document.head={appendChild:s=>{for(const q of f.quotes)ctx.window['v_'+(q.code==='QQQM'?'us':q.code==='513390'?'sh':'sz')+q.code]=q.code==='QQQM'?f.rawUsQQQM:f.rawAshares[q.code];s.onload();}};
let parsed;ctx.capture=d=>{parsed=d;};run('fetchTencentQuotes(PORTFOLIO,capture)');
for(const q of f.quotes){
 const us=q.code==='QQQM',item='{code:'+JSON.stringify(q.code)+',isUsStock:'+us+'}',raw=parsed[q.code];
 assert.equal(raw.f43,q.price);assert.equal(raw.f60,q.previousClose);assert.equal(raw.iopv,q.iopv);
 const cand=json('createQuoteCandidate('+item+','+JSON.stringify(raw)+',"tencent")');
 assert.equal(cand.quoteTime,q.quoteTime);
 const rows=json('combineHistory('+item+',[])');assert.equal(rows.length,us?249:240);
 assert.equal(rows.at(-1)[0],'2026-12-29');assert(!rows.some(r=>r[0]==='2026-12-30'),'morning sample cannot become close');
 if(us){
  assert.deepEqual(rows.at(-1),['2026-12-29',277.83,null]);assert(rows.every(r=>r[2]===null));
  assert.equal(cand.sessionState,'closed');assert.equal(cand.stale,false);
  assert.equal(run('readIopvArchive('+item+').length'),0);assert.equal(f.rawUsQQQM.split('~')[2],'QQQM.OQ');
  assert.equal(f.qqqmHistoryAudit.symbol,'QQQM');assert.equal(f.qqqmHistoryAudit.close,q.price);
  assert.equal(f.qqqmHistoryAudit.date,'2026-12-29');assert.match(f.qqqmHistoryAudit.yahooStatus,/unavailable.*own raw regular close.*no proxy/);
  storage.set('etf-closes-v1-QQQM','[["2026-12-29",999,99]]');
  assert.deepEqual(json('combineHistory('+item+',[["2026-12-29",888,88]])'),rows);storage.clear();continue;
 }
 const nav=f.publishedNav[q.code];assert.equal(nav.date,'2026-12-28');
 assert.deepEqual(json('getStaticPublishedNavRows('+JSON.stringify(q.code)+').find(r=>r[0]==="'+nav.date+'")'),[nav.date,nav.nav]);
 assert.deepEqual(f.navResponses[q.code].rows[0],nav);
 const latest=json('getLatestStaticNavSnapshot('+JSON.stringify(q.code)+')');
 assert(latest.date>=nav.date);assert.deepEqual(json('PUBLISHED_NAV_CACHE['+JSON.stringify(q.code)+']'),latest);
 assert.deepEqual(json('getStaticPublishedNavRows('+JSON.stringify(q.code)+').find(r=>r[0]==="'+latest.date+'")'),[latest.date,latest.nav]);
 const previous=close.quotes.find(p=>p.code===q.code);assert.equal(rows.at(-1)[1],previous.price);assert.equal(q.previousClose,previous.price);
 const archived=json('getArchivedCloseIopv('+item+',"2026-12-29")');
 assert.deepEqual(archived.slice(0,3),[previous.quoteTime,previous.price,previous.iopv]);
 assert.equal(run('getArchivedCloseIopv('+item+',"2026-12-30")'),null);
 const refs=json('buildHistoricalReferenceRows('+JSON.stringify(rows)+',getStaticPublishedNavRows('+JSON.stringify(q.code)+'),'+item+')');
 const historicalNav=json('getStaticPublishedNavRows('+JSON.stringify(q.code)+').filter(r=>r[0]<="2026-12-29").at(-1)');
 assert(Math.abs(refs.at(-1)[2]-(previous.price/historicalNav[1]-1)*100)<1e-9);
 assert.notEqual(nav.nav,previous.iopv);assert.notEqual(q.iopv,previous.iopv);
 const selected=json('selectNav('+item+','+JSON.stringify({[q.code]:raw})+')');assert.equal(selected.nav,q.iopv);
 assert.equal(selected.navIsCloseIopv,false);assert.notEqual(q.iopv,nav.nav);
 if(q.status==='S'){
  assert.equal(cand.suspended,true);assert.equal(cand.noTrades,true);assert.equal(cand.stale,true);
  for(const key of ['f46','f44','f45'])assert.equal(run('fmtMetric('+JSON.stringify(cand[key])+',3)'),'--');
  assert.equal(run('cls('+cand.f170+')'),'flat');assert.equal(selected.navIsLatest,false);assert.equal(selected.navIsHaltIopv,true);
 }else{
  assert.equal(cand.suspended,false);assert.equal(cand.noTrades,false);assert.equal(cand.stale,false);
  assert.equal(selected.navIsLatest,true);assert.equal(selected.navIsHaltIopv,false);
  assert.equal(cand.f46,q.open);assert.equal(cand.f44,q.high);assert.equal(cand.f45,q.low);
 }
 assert.equal(run('recordCompletedClose('+item+','+JSON.stringify(cand)+')'),false);
}
assert.equal(run('cls(-1)'),'down');assert.equal(run('cls(0)'),'flat');assert.equal(run('cls(1)'),'up');
assert(/\.up\s*\{[^}]*var\(--up\)/.test(html)&&/--up:#ef4444/.test(html),'positive values use red');
assert(/\.down\s*\{[^}]*var\(--down\)/.test(html)&&/--down:#22c55e/.test(html),'negative values use green');
console.log('PASS: December 30 morning — fixed symbols, 240 A-share/249 QQQM own closes through 12/29; raw previous close and archived IOPV preserved; disclosed 12/28 NAV separate from historical reference and sampled halt/live IOPV; neutral -- OHLC, red-up/green-down, no morning close invention, poisoned QQQM cache rejected and comparison-only holdings');
