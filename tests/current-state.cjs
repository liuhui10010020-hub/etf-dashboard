'use strict';
// Run at patrol time, not against a frozen fixture clock. Cold-start cache must be complete.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
const ctx=vm.createContext({Date,Intl,Map,Set,window:{},document:{getElementById:()=>null},console,localStorage:{getItem:()=>null}});
const run=code=>vm.runInContext(code,ctx);
for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if(!/\bsrc=/.test(m[1])&&(m[2].includes('const STATIC_HIST_DATA')||m[2].includes('const patch =')))run(m[2]);
}
ctx.getStaticHistory=p=>run(`STATIC_HIST_DATA[${JSON.stringify(p.code)}]||[]`);
for(const file of ['quote-integrity.js','history-integrity.js'])run(fs.readFileSync(path.join(root,file),'utf8'));
// Load the exact NAV selector the page uses, rather than trusting a mirror constant.
const navStart=html.indexOf('const DATED_PUBLISHED_NAV_CACHE =');
const navEnd=html.indexOf('PORTFOLIO.forEach(p=>{',navStart);
run(html.slice(navStart,navEnd));
const navCache=vm.runInNewContext('('+html.match(/const PUBLISHED_NAV_CACHE = (\{[\s\S]*?\});/)[1]+')');
const now=new Date(),cnDate=run('getMarketDate({code:"159655"})'),cnStamp=run('getQuoteStamp({code:"159655"},{f86:Date.now()/1000})');
let cnCursor=new Date(cnDate+'T12:00:00Z');
if(!run(`isChinaTradingDate("${cnDate}")`)||cnStamp.slice(11,16)<'15:00')cnCursor.setUTCDate(cnCursor.getUTCDate()-1);
while(!run(`isChinaTradingDate("${cnCursor.toISOString().slice(0,10)}")`))cnCursor.setUTCDate(cnCursor.getUTCDate()-1);
const expectedCn=cnCursor.toISOString().slice(0,10),expectedUs=run('getExpectedUsCloseDate()');
const audit=[];
for(const code of ['513390','159655','159501','QQQM']) {
  let snapshot=null;
  const rows=run(`combineHistory({code:"${code}",isUsStock:${code==='QQQM'}},[])`),expected=code==='QQQM'?expectedUs:expectedCn;
  assert.equal(rows.at(-1)?.[0],expected,`${code} cold cache is stale at ${now.toISOString()}; expected completed close ${expected}`);
  if(code==='QQQM') {
    assert(rows.every(row=>row[2]===null));
    assert.equal(run('readIopvArchive({code:"QQQM",isUsStock:true}).length'),0);
  } else {
    // A fresh closing-price cache alone is insufficient: its real collected IOPV must be archived too.
    const archived=JSON.parse(run(`JSON.stringify(getArchivedCloseIopv({code:"${code}"},"${expected}"))`));
    assert(archived,`${code} missing collected closing IOPV archive for ${expected}`);
    assert.equal(archived[1],rows.at(-1)[1],`${code} archived price disagrees with completed close`);
    assert(Number.isFinite(archived[2])&&archived[2]>0,`${code} invalid collected IOPV`);
    // QDII overseas NAV can be published at T+2 China business days. Never demand undisclosed values.
    const cutoff=new Date(cnDate+'T12:00:00Z');let days=0;
    while(days<2){cutoff.setUTCDate(cutoff.getUTCDate()-1);if(run(`isChinaTradingDate("${cutoff.toISOString().slice(0,10)}")`))days++;}
    const minimum=cutoff.toISOString().slice(0,10);snapshot=JSON.parse(run(`JSON.stringify(getLatestStaticNavSnapshot("${code}"))`));
    // The card/chart use the DATED tail; a missing or stale snapshot is a UI regression, not a fixture lag.
    assert(snapshot,`${code} has no dated published NAV available to the page`);
    assert(snapshot.date>=minimum,`${code} displayed published NAV ${snapshot.date} is older than permitted QDII lag ${minimum}; re-check official source`);
    assert(snapshot.date<=cnDate&&snapshot.nav>0);
    // PUBLISHED_NAV_CACHE is a mirror; a split brain would hide the stale DATED table from this gate.
    if(navCache[code]&&navCache[code].date!==snapshot.date)
      console.warn(`${code} PUBLISHED_NAV_CACHE ${navCache[code].date} drifted from displayed DATED tail ${snapshot.date}`);
    assert.equal(snapshot.nav,navCache[code]?navCache[code].nav:snapshot.nav);
  }
  audit.push({code,rows:rows.length,lastDate:rows.at(-1)[0],lastClose:rows.at(-1)[1],publishedNav:snapshot||null});
}
console.log(JSON.stringify({ok:true,checkedAt:now.toISOString(),expectedCn,expectedUs,audit}));
