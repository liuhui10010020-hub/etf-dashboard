'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8'),f=require('./fixtures/morning-2026-12-22.json');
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
 const rows=json('combineHistory('+item+',[])');assert.equal(rows.length,us?244:234);
 assert.equal(rows.at(-1)[0],'2026-12-21');assert(!rows.some(r=>r[0]==='2026-12-22'),'morning sample cannot become close');
 if(us){
  assert.deepEqual(rows.at(-1),['2026-12-21',279.21,null]);assert(rows.every(r=>r[2]===null));
  assert.equal(rows.at(-2)[1],279.05,'never rewrite the unadjusted historical close to adjusted prior reference');
  assert.equal(q.previousClose,278.56);assert.equal(cand.sessionState,'closed');assert.equal(cand.stale,false);
  assert.equal(run('readIopvArchive('+item+').length'),0);assert.equal(f.rawUsQQQM.split('~')[2],'QQQM.OQ');
  assert.equal(f.qqqmHistoryAudit.symbol,'QQQM');assert.equal(f.qqqmHistoryAudit.close,q.price);assert.match(f.qqqmHistoryAudit.yahooError,/unpublished/);
  continue;
 }
 const nav=f.publishedNav[q.code];
 assert(json('getStaticPublishedNavRows('+JSON.stringify(q.code)+')').some(r=>r[0]===nav.date&&r[1]===nav.nav),'retain immutable recorded NAV');
 const latest=json('getLatestStaticNavSnapshot('+JSON.stringify(q.code)+')');assert(latest.date>=nav.date);
 assert.deepEqual(json('PUBLISHED_NAV_CACHE['+JSON.stringify(q.code)+']'),latest);
 const selected=json('selectNav('+item+','+JSON.stringify({[q.code]:raw})+')');assert.equal(selected.nav,q.iopv);
 assert.equal(selected.navIsCloseIopv,false);assert.notEqual(q.iopv,nav.nav);
 if(q.status==='S'){
  assert.equal(cand.suspended,true);assert.equal(cand.noTrades,true);assert.equal(cand.stale,true);
  for(const key of ['f46','f44','f45'])assert.equal(run('fmtMetric('+JSON.stringify(cand[key])+',3)'),'--');
  assert.equal(run('cls('+cand.f170+')'),'flat');assert.equal(selected.navIsLatest,false);assert.equal(selected.navIsHaltIopv,true);
 }else{
  assert.equal(q.code,'159655');assert.equal(cand.stale,false);assert.equal(cand.f46,q.open);assert.equal(cand.f44,q.high);assert.equal(cand.f45,q.low);assert.equal(selected.navIsLatest,true);
 }
}
assert.match(html,/涨跌参考前收/);assert.match(html,/历史图为自身未复权收盘/);
assert.equal(run('cls(-1)'),'down');assert.equal(run('cls(0)'),'flat');assert.equal(run('cls(1)'),'up');
console.log('PASS: December 22 cold start — fixed targets, 234 A-share/244 QQQM own closes, 12/18 dated NAV, halted IOPV reference and missing OHLC, QQQM adjusted-reference vs raw-history distinction');
