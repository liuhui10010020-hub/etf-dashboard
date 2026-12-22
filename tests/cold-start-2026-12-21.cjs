'use strict';
// Real mixed-session response replay: two halts, one live ETF, QQQM completed own close.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),f=require('./fixtures/morning-2026-12-21.json');
let clock=Date.parse(f.checkedAt);class Clock extends Date{constructor(...a){super(...(a.length?a:[clock]));}static now(){return clock;}}
const storage=new Map();
const ctx=vm.createContext({Date:Clock,Intl,Map,Set,console,window:{},document:{getElementById:()=>null},setTimeout:()=>1,clearTimeout:()=>{},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
const run=c=>vm.runInContext(c,ctx),json=c=>JSON.parse(run('JSON.stringify('+c+')'));
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))if(!/\bsrc=/.test(m[1])&&(m[2].includes('const STATIC_HIST_DATA')||m[2].includes('const patch =')))run(m[2]);
for(const file of ['quote-integrity.js','history-integrity.js','extended-quotes.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
ctx.getStaticHistory=p=>json('STATIC_HIST_DATA['+JSON.stringify(p.code)+']||[]');
run(html.slice(html.indexOf('const PORTFOLIO ='),html.indexOf('/* ============ 工具')));
run(html.slice(html.indexOf('const fmt ='),html.indexOf('function getFallbackNavLabel')));
const start=html.indexOf('      const tx = txData[p.code];'),end=html.indexOf('      updateNavDisplay(p);',start);
run('function selectNav(p,txData){'+html.slice(start,end)+'return p;}');
run(html.slice(html.indexOf('function fetchTencentQuotes('),html.indexOf('function fetchAll(')));
assert.deepEqual(json('ETF_TARGET_CODES'),f.fixedTargets);
assert.deepEqual(json('PORTFOLIO.map(p=>p.code)'),['513390','159655','159501','QQQM']);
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
 const rows=json('combineHistory('+item+',[])');assert.equal(rows.length,us?243:233);
 assert.equal(rows.at(-1)[0],'2026-12-18');assert(!rows.some(r=>r[0]==='2026-12-21'),'morning sample cannot become close');
 if(us){
  assert.deepEqual(rows.at(-1),['2026-12-18',279.05,null]);assert(rows.every(r=>r[2]===null));
  assert.equal(cand.sessionState,'closed');assert.equal(cand.stale,false);assert.equal(run('readIopvArchive('+item+').length'),0);
  assert.equal(f.rawUsQQQM.split('~')[2],'QQQM.OQ');assert.equal(f.qqqmHistoryAudit.symbol,'QQQM');assert.equal(f.qqqmHistoryAudit.date,'2026-12-18');
  assert(Math.abs(f.qqqmHistoryAudit.close-q.price)<0.005);continue;
 }
 const nav=f.publishedNav[q.code];
 // Recorded source NAV is immutable; the maintained latest cache may advance later.
 assert(json('getStaticPublishedNavRows('+JSON.stringify(q.code)+')').some(r=>r[0]===nav.date&&r[1]===nav.nav));
 const latest=json('getLatestStaticNavSnapshot('+JSON.stringify(q.code)+')');assert(latest.date>=nav.date);
 assert.deepEqual(json('PUBLISHED_NAV_CACHE['+JSON.stringify(q.code)+']'),latest);
 const selected=json('selectNav('+item+','+JSON.stringify({[q.code]:raw})+')');assert.equal(selected.nav,q.iopv);
 assert.equal(selected.navIsCloseIopv,false);assert.notEqual(q.iopv,nav.nav);
 if(q.status==='S'){
  assert.equal(cand.suspended,true);assert.equal(cand.noTrades,true);assert.equal(cand.stale,true);
  for(const key of ['f46','f44','f45'])assert.equal(run('fmtMetric('+JSON.stringify(cand[key])+',3)'),'--');
  assert.equal(run('cls('+cand.f170+')'),'flat');assert.equal(selected.navIsLatest,false);assert.equal(selected.navIsHaltIopv,true);
  assert.equal(run('getArchivedCloseIopv('+item+',"2026-12-21")'),null);
 }else{
  assert.equal(q.code,'159655');assert.equal(cand.suspended,false);assert.equal(cand.noTrades,false);assert.equal(cand.stale,false);
  assert.equal(cand.f46,q.open);assert.equal(cand.f44,q.high);assert.equal(cand.f45,q.low);
  assert.equal(selected.navIsLatest,true);assert.equal(run('cls('+cand.f170+')'),'up');
 }
}
clock=Date.parse('2026-12-21T08:00:00Z');
for(const [stamp,haltAllowed,closeExpected] of [['20261221153500',true,false],['20261221153600',false,true],['20261221160000',false,true]]){
 const raw={...parsed['513390'],quoteTime:stamp};
 const p=json('selectNav({code:"513390",isUsStock:false},'+JSON.stringify({'513390':raw})+')');
 assert.equal(p.navIsHaltIopv,haltAllowed,'halt IOPV reference must honor 15:35 cutoff '+stamp);
 assert.equal(p.navIsLatest,false);assert.equal(p.navIsCloseIopv,closeExpected);
 if(closeExpected) assert.equal(p.navFallbackDate,'2026-12-21 15:07:58');
}
assert.equal(run('cls(-1)'),'down');assert.equal(run('cls(0)'),'flat');
console.log('PASS: December 21 mixed-session cold start — 233 A-share closes, 243 QQQM own closes; dated 12/17 NAV mirror; halted reference IOPV vs live IOPV; no OHLC invention or intraday close; fixed identities and holdings preserved');
