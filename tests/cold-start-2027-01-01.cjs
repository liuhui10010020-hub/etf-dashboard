'use strict';
// New-year holiday replay: real last-session quotes are references, never Jan 1 trades.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),f=require('./fixtures/morning-2027-01-01.json');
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
assert.deepEqual(json('ETF_TARGET_CODES'),['513390','159655','159501','QQQM']);assert.deepEqual(json('PORTFOLIO.map(p=>p.code)'),f.fixedTargets);
assert.equal(run('PORTFOLIO.filter(p=>!p.isCompare).reduce((s,p)=>s+p.totalAmt,0)'),650099);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").totalVol'),0);assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").isCompare'),true);
assert.match(run('PORTFOLIO.find(p=>p.code==="159501").name'),/嘉实.*纳指100/);
assert.equal(run('isChinaTradingDate("2027-01-01")'),false);
ctx.document.createElement=()=>({remove(){}});ctx.document.head={appendChild:s=>{for(const q of f.quotes)ctx.window['v_'+(q.code==='QQQM'?'us':q.code==='513390'?'sh':'sz')+q.code]=q.code==='QQQM'?f.rawUsQQQM:f.rawAshares[q.code];s.onload();}};
let parsed;ctx.capture=d=>{parsed=d;};run('fetchTencentQuotes(PORTFOLIO,capture)');
for(const q of f.quotes){
 const us=q.code==='QQQM',item='{code:'+JSON.stringify(q.code)+',isUsStock:'+us+'}',raw=parsed[q.code];
 assert.equal(raw.f43,q.price);assert.equal(raw.f60,q.previousClose);assert.equal(raw.iopv,q.iopv);
 const cand=json('createQuoteCandidate('+item+','+JSON.stringify(raw)+',"tencent")');assert.equal(cand.quoteTime,q.quoteTime);
 const rows=json('combineHistory('+item+',[])');assert.equal(rows.length,us?251:242);assert.equal(rows.at(-1)[0],'2026-12-31');assert.equal(rows.at(-1)[1],q.price);assert(!rows.some(r=>r[0]>='2027-01-01'));
 if(us){
  assert(rows.every(r=>r[2]===null));assert.equal(cand.sessionState,'closed');assert.equal(cand.stale,false);
  assert.equal(run('readIopvArchive('+item+').length'),0);assert.equal(f.rawUsQQQM.split('~')[2],'QQQM.OQ');assert.equal(f.qqqmHistoryAudit.symbol,'QQQM');assert.equal(f.qqqmHistoryAudit.close,q.price);
  storage.set('etf-closes-v1-QQQM','[["2026-12-31",999,99]]');assert.deepEqual(json('combineHistory('+item+',[["2026-12-31",888,88]])'),rows);storage.clear();continue;
 }
 const nav=f.publishedNav[q.code];assert.equal(nav.date,'2026-12-30');assert.deepEqual(f.navResponses[q.code].rows[0],nav);
 assert.deepEqual(json('getLatestStaticNavSnapshot('+JSON.stringify(q.code)+')'),nav);assert.deepEqual(json('PUBLISHED_NAV_CACHE['+JSON.stringify(q.code)+']'),nav);
 const archive=json('getArchivedCloseIopv('+item+',"2026-12-31")');assert.equal(archive[1],q.price);assert(archive[2]>0);
 const before=json('readIopvArchive('+item+')');
 const selected=json('selectNav('+item+','+JSON.stringify({[q.code]:raw})+')');assert.equal(selected.nav,nav.nav);assert.equal(selected.navIsLatest,false);assert.equal(selected.navIsCloseIopv,false);assert.equal(selected.navIsHaltIopv,false);
 assert.equal(cand.stale,true);
 // Candidates retain the source session's OHLC; the actual rendering gate must hide it.
 ctx.d=cand;ctx.p={code:q.code,isUsStock:us};run(html.match(/  const ohlcUnavailable = [^\n]+\n  const openMissing = [^\n]+\n  const rangeMissing = [^\n]+/)[0].replace(/const /g,'var '));
 assert.equal(run('openMissing'),true);assert.equal(run('rangeMissing'),true);
 assert.match(html,/opEl\.textContent = openMissing \? '--'/);assert.match(html,/hlEl\.textContent = ohlcUnavailable \? '-- \/ --'/);
 assert.equal(run('recordCompletedClose('+item+','+JSON.stringify(cand)+')'),false);assert.deepEqual(json('readIopvArchive('+item+')'),before);
}
assert.equal(run('cls(-1)'),'down');assert.equal(run('cls(0)'),'flat');assert.equal(run('cls(1)'),'up');
console.log('PASS: January 1 holiday cold start — fixed targets; 242 A-share / 251 QQQM own closes through Dec 31; Dec 30 disclosed NAV references distinct from archived IOPV; stale A-share OHLC --; no invented holiday trades; poisoned QQQM cache rejected and comparison-only holdings');
