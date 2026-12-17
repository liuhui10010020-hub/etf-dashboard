'use strict';
// Frozen morning observation validates independent disclosure values without changing older captures.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const fixture=require('./fixtures/morning-2026-12-16.json'),clock=Date.parse(fixture.checkedAt);
class Clock extends Date {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
const ctx=vm.createContext({Date:Clock,Intl,Map,Set,window:{},document:{getElementById:()=>null},console,localStorage:{getItem:()=>null}});
const run=code=>vm.runInContext(code,ctx),json=code=>JSON.parse(run('JSON.stringify('+code+')'));
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))if(!/\bsrc=/.test(m[1])&&(m[2].includes('const STATIC_HIST_DATA')||m[2].includes('const patch =')))run(m[2]);
ctx.getStaticHistory=p=>run(`STATIC_HIST_DATA[${JSON.stringify(p.code)}]||[]`);
for(const file of ['quote-integrity.js','history-integrity.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
const start=html.indexOf('const DATED_PUBLISHED_NAV_CACHE =');run(html.slice(start,html.indexOf('PORTFOLIO.forEach(p=>{',start)));
assert.deepEqual(json('ETF_TARGET_CODES'),fixture.fixedTargets);
for(const [code,nav] of Object.entries(fixture.publishedNav)){
  // The frozen 12/14 disclosure stays an immutable fact; later patrols may extend the retrospective tail.
  assert.deepEqual(json(`getStaticPublishedNavRows('${code}').find(row=>row[0]==='${nav.date}')`),[nav.date,nav.nav]);
  const latest=json(`getLatestStaticNavSnapshot('${code}')`);
  assert(latest.date>=nav.date&&latest.nav>0);
  assert.deepEqual(json(`PUBLISHED_NAV_CACHE['${code}']`),latest);
  assert.deepEqual(json(`getStaticPublishedNavRows('${code}').at(-1)`),[latest.date,latest.nav]);
}
const raw=fixture.rawUsQQQM.split('~');assert.equal(raw[2],'QQQM.OQ');assert.equal(raw[30].slice(0,10),fixture.qqqmHistory.date);
assert.equal(Number(raw[3]),fixture.qqqmHistory.close);assert(Number(raw[6])>0);
const rows=json('combineHistory({code:"QQQM",isUsStock:true},[])');
assert.equal(rows.length,fixture.qqqmHistory.rows);assert.deepEqual(rows.at(-1),[fixture.qqqmHistory.date,fixture.qqqmHistory.close,null]);
assert(rows.every(r=>r[2]===null));assert.equal(run('getLatestStaticNavSnapshot("QQQM")'),null);
console.log('PASS: December 16 cold cache — three 12/14 disclosed NAVs independently captured, 240 real QQQM own closes through 12/15 at 257.95; no A-share IOPV applied to QQQM');
