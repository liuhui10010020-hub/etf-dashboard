'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const f=require('./fixtures/close-2026-12-29.json'),clock=Date.parse(f.auditTime);
class Clock extends Date{constructor(...a){super(...(a.length?a:[clock]));}static now(){return clock;}}
const storage=new Map(),dom=new Map(),logs=[];
const ctx=vm.createContext({Date:Clock,Intl,Map,Set,console:{error:(...a)=>logs.push(a),log(){}},window:{},document:{getElementById:()=>null},setTimeout:()=>1,clearTimeout(){},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
const run=c=>vm.runInContext(c,ctx),json=c=>JSON.parse(run('JSON.stringify('+c+')'));
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))if(!/\bsrc=/.test(m[1])&&(m[2].includes('const STATIC_HIST_DATA')||m[2].includes('const patch =')))run(m[2]);
for(const file of ['quote-integrity.js','history-integrity.js','extended-quotes.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
ctx.getStaticHistory=p=>json('STATIC_HIST_DATA['+JSON.stringify(p.code)+']||[]');
run(html.slice(html.indexOf('const PORTFOLIO ='),html.indexOf('/* ============ 工具')));
run(html.slice(html.indexOf('const fmt ='),html.indexOf('function getFallbackNavLabel')));
// SSE and SZSE official 2027 notices, verified independently on the patrol date.
const holidays=['2027-01-01','2027-02-05','2027-02-08','2027-02-09','2027-02-10','2027-02-11','2027-02-12','2027-04-05','2027-05-03','2027-05-04','2027-05-05','2027-06-09','2027-09-15','2027-10-01','2027-10-04','2027-10-05','2027-10-06','2027-10-07'];
for(const date of holidays){
 assert.equal(run(`isChinaTradingDate('${date}')`),false,date);
 assert.equal(run(`isChinaTradingTime(new Date('${date}T02:00:00Z'))`),false,date);
 assert.deepEqual(json(`sanitizeHistory({code:'513390'},[['${date}',2.4]],new Date('2027-12-31T08:00:00Z'))`),[]);
 assert.equal(run(`isIopvCurrent({code:'513390'},2.1,'${date} 10:00:00',new Date('${date}T02:00:10Z'))`),false,date);
}
for(const date of ['2027-01-04','2027-02-15','2027-04-06','2027-05-06','2027-06-10','2027-09-16','2027-10-08'])assert.equal(run(`isChinaTradingDate('${date}')`),true,date);
for(const date of ['2027-01-31','2027-02-14','2027-05-08','2027-09-26','2027-10-09','2028-01-03'])assert.equal(run(`isChinaTradingDate('${date}')`),false,date+' weekend/uncovered future');
ctx.$=selector=>{if(!dom.has(selector))dom.set(selector,{textContent:'',innerHTML:'',className:'',style:{},classList:{remove(){},add(){}}});return dom.get(selector);};
ctx.liveData={};
run(html.slice(html.indexOf('function applyLive('),html.indexOf('function applySummary(')));
// Actual renderer: no traded/stale quote may leave colored P&L in any held-trade row.
ctx.held=json('PORTFOLIO.find(p=>p.code==="513390")');
for(const stale of [true,false]){
 ctx.quote={valid:true,f43:2.434,f60:2.417,f46:2.43,f44:2.437,f45:2.429,f47:365044,f170:0.70,stale,quoteTime:'2026-12-29 15:07:18',noTrades:stale};
 run('applyLive(held,quote,false)');
 for(const t of ctx.held.trades)for(const prefix of ['tpnl','tamt']){
  const rendered=ctx.$('#'+prefix+'-513390-'+t.date).innerHTML;
  if(stale)assert.match(rendered,/class="flat"/);else assert.match(rendered,/class="(?:up|down|flat)"/);
 }
 for(const prefix of ['avgpnl','avgpamt']){
  const rendered=ctx.$('#'+prefix+'-513390').innerHTML;
  if(stale)assert.match(rendered,/class="flat"/);else assert.match(rendered,/class="down"/);
 }
 assert.equal(ctx.$('#op-513390').textContent,stale?'--':'2.430');
 assert.equal(ctx.$('#hl-513390').textContent,stale?'-- / --':'2.437 / 2.429');
}
// A successful Tencent sample is archived BEFORE the optional Eastmoney callback.
// Simulate the second provider never calling back, with no pre-existing browser cache.
storage.clear();ctx.liveData={};ctx.fetching=false;ctx.FIELDS='';
ctx.normalized=Object.fromEntries(f.quotes.map(q=>[q.code,{f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,f170:q.changePercent,status:q.status,quoteTime:q.quoteTime,iopv:q.iopv}]));
ctx.fetchTencent=(_items,cb)=>cb(ctx.normalized);
let waiting=0;ctx.emJsonp=()=>{waiting++;};
ctx.applySummary=()=>{};ctx.updateNavDisplay=()=>{};ctx.updateLiveStatus=()=>{};
run(html.slice(html.indexOf('function fetchAll('),html.indexOf('function parseTradeDate(')));
run('fetchAll()');assert.equal(waiting,4);assert.equal(ctx.fetching,true);
assert.deepEqual(logs,[],'No immediate-render/archive errors');
for(const q of f.quotes){
 const closes=JSON.parse(storage.get('etf-closes-v1-'+q.code)||'[]');
 assert.deepEqual(closes.at(-1),[q.quoteTime.slice(0,10),q.price]);
 const samples=JSON.parse(storage.get('etf-iopv-v1-'+q.code)||'[]');
 if(q.code==='QQQM')assert.deepEqual(samples,[]);else {
  assert.deepEqual(samples.at(-1),[q.quoteTime,q.price,q.iopv,{source:'tencent-iopv-v2',navTime:q.quoteTime,collectedAt:f.auditTime}]);
 }
}
console.log('PASS: official 2027 SSE/SZSE holidays and reopening dates; uncovered future fail-closed; stale trade/weighted P&L neutral and -- OHLC; own close/IOPV samples persisted despite a stalled second provider; QQQM never receives IOPV');
