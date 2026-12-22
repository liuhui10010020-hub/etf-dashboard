'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const clock=Date.parse('2026-12-22T07:09:41Z');
class Clock extends Date{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
const ctx=vm.createContext({Date:Clock,Intl,Map,Set,console,window:{},document:{getElementById:()=>null},localStorage:{getItem:()=>null},setTimeout:()=>1,clearTimeout:()=>{}});
const run=c=>vm.runInContext(c,ctx),value=c=>JSON.parse(run('JSON.stringify('+c+')'));
for(const file of ['quote-integrity.js','history-integrity.js','extended-quotes.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
run(html.slice(html.indexOf('const fmt ='),html.indexOf('function getFallbackNavLabel')));
const dom=new Map();ctx.$=s=>{if(!dom.has(s))dom.set(s,{textContent:'',innerHTML:'',className:'',style:{},classList:{remove(){},add(){}}});return dom.get(s);};
ctx.liveData={};
run(html.slice(html.indexOf('function applyLive('),html.indexOf('function applySummary(')));
// Positive cached amount must not override an explicit zero or negative trade volume.
for(const code of ['513390','159655','159501','QQQM'])for(const volume of [0,-1]){
 const us=code==='QQQM';
 const raw={f43:2.4,f60:2.3,f46:2.3,f44:2.5,f45:2.2,f47:volume,f48:100000,status:'',quoteTime:us?'2026-12-21 16:00:01':'2026-12-22 15:09:29'};
 ctx.item={code};ctx.raw=raw;
 const q=value('createQuoteCandidate(item,raw,"tencent")');
 assert.equal(q.noTrades,true);assert.equal(q.stale,true);
 ctx.quote=q;ctx.item={code,isCompare:true,trades:[]};
 run('applyLive(item,quote,false)');
 assert.equal(dom.get('#op-'+code).textContent,'--');
 assert.equal(dom.get('#hl-'+code).textContent,'-- / --');
}
// An absent/reversed US flag cannot create a NAV-derived curve or change chart semantics.
for(const code of ['QQQM','QQQ','159941']){
 ctx.item={code,isUsStock:false};
 assert.deepEqual(value('buildHistoricalReferenceRows([["2026-12-21",279.21,99]],[["2026-12-18",1.7]],item)'),[['2026-12-21',279.21,null]]);
}
assert.deepEqual(value('buildHistoricalReferenceRows([["2026-12-22",2.415,null]],[["2026-12-18",2.0859]],{code:"513390"})'),[['2026-12-22',2.415,(2.415/2.0859-1)*100]]);
assert(!html.includes('p.isUsStock'));assert(!html.includes('item.isUsStock'));
run('var options; var optionChart={setOption:o=>{options=o;}};');
ctx.document.getElementById=()=>({});ctx.echarts={getInstanceByDom:()=>run('optionChart')};
ctx.$=()=>null;ctx.getStaticHistory=()=>[];
run(html.slice(html.indexOf('function renderChart('),html.indexOf('/* ============ 初始化')));
ctx.item={code:'QQQM',name:'QQQM',isUsStock:false,trades:[],historySource:'QQQM own close'};
run('renderChart(item,[["2026-12-18",279.05,99],["2026-12-21",279.21,99]])');
assert.equal(run('options.series.length'),1);assert.equal(run('options.series[0].name'),'QQQM自身收盘价');
assert.equal(run('options.yAxis.length'),1);assert.deepEqual(value('options.legend.data'),['QQQM自身收盘价']);
console.log('PASS: zero/negative volume with cached positive amount renders -- OHLC; QQQM missing/reversed flag remains one own-price-only curve and cannot receive NAV ratios');
