const fs = require('node:fs');
const vm = require('node:vm');
const nodeAssert = require('node:assert/strict');
let assertionCount = 0;
const assert = new Proxy(nodeAssert, {
  apply(target, receiver, args) { assertionCount++; return Reflect.apply(target, receiver, args); },
  get(target, key) {
    const value = Reflect.get(target, key);
    return typeof value === 'function' ? (...args) => {
      assertionCount++; return Reflect.apply(value, target, args);
    } : value;
  }
});
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const storage = new Map();
const context = vm.createContext({console, Date, Intl, Map, Set, window:{},
  fmt:(n,d)=>Number(n).toFixed(d), setTimeout, clearTimeout,
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),
    removeItem:k=>storage.delete(k),key:i=>Array.from(storage.keys())[i]??null,get length(){return storage.size;}},
  document:{getElementById:()=>null}});
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (/\bsrc=/.test(match[1])) continue;
  new vm.Script(match[2]);
  if (match[2].includes('const STATIC_HIST_DATA') || match[2].includes('const patch =')) {
    vm.runInContext(match[2], context);
  }
}
context.getStaticHistory = item => vm.runInContext(`STATIC_HIST_DATA[${JSON.stringify(item.code)}] || []`, context);
for (const file of ['quote-integrity.js','history-integrity.js','extended-quotes.js']) {
  vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'), context);
}
const run = expression => vm.runInContext(expression, context);
run('var cn={code:"513390",isUsStock:false}; var us={code:"QQQM",isUsStock:true}; var now=new Date("2026-11-17T02:10:00Z"); var raw={f43:2.38,f60:2.38,f46:0,f44:0,f45:0,f47:0,status:"S",quoteTime:"20261117101000"}');
run('var stopped=createQuoteCandidate(cn,raw,"tencent",now)');
assert.equal(run('stopped.suspended'), true);
assert.equal(run('stopped.stale'), true);
assert.equal(run('stopped.noTrades'), true);
assert.equal(run('stopped.f43'), 2.38);
assert.match(run('quoteNote(cn,stopped)'), /停牌中.*接口响应.*非成交时间/);
assert.equal(run('isIopvCurrent(cn,2.0411,stopped.quoteTime,now)'), true);
assert.equal(((2.38/2.0411-1)*100).toFixed(2), '16.60');
assert.equal(run('recordCompletedClose(cn,stopped,new Date("2026-11-17T07:10:00Z"))'), false);
// Even a feed returning non-zero old OHLC must retain the confirmed suspension.
assert.equal(run('createQuoteCandidate(cn,{...raw,f46:2.39,f44:2.4,f45:2.37,f47:1000},"eastmoney",now).stale'), true);
run('var trading={...raw,status:"",f46:2.39,f44:2.4,f45:2.37,f47:1000}; var resumed=createQuoteCandidate(cn,trading,"tencent",now)');
assert.equal(run('resumed.suspended'), false);
assert.equal(run('resumed.stale'), false);
assert.equal(run('pickBestQuote(stopped,resumed).stale'), false);
assert.equal(run('createQuoteCandidate(cn,{...trading,quoteTime:"20261117100000"},"tencent",now).stale'), true);
assert.equal(run('createQuoteCandidate(cn,{...trading,quoteTime:"2026-11-17"},"tencent",now).stale'), true);
assert.match(run('quoteNote(cn,createQuoteCandidate(cn,{...trading,quoteTime:"2026-11-16"},"kline_fallback",now))'), /源仅提供日期/);
assert.equal(run('createQuoteCandidate(cn,{...trading,f43:0,f60:0},"tencent",now).valid'), false);
assert.equal(run('createQuoteCandidate(cn,{...trading,status:"S",quoteTime:"20261116151000"},"tencent",now).suspended'), false);
// US prices need a timestamp, no future time and a bounded completed-session age.
run('var usRaw={f43:272.49,f60:279.97,f46:276.0,f44:277.0,f45:271.0,f47:1000,quoteTime:"20261116160001"}; var regular=createQuoteCandidate(us,usRaw,"tencent",now)');
assert.equal(run('regular.stale'), false);
assert.equal(run('createQuoteCandidate(us,{...usRaw,quoteTime:"20261111160001"},"tencent",now).stale'), true);
assert.equal(run('createQuoteCandidate(us,{...usRaw,quoteTime:""},"tencent",now).stale'), true);
assert.equal(run('createQuoteCandidate(us,{...usRaw,quoteTime:"20261117160001"},"tencent",now).stale'), true);
run('us.extSnapshot={price:273.10,time:"2026-11-16 20:01:00",tag:"after"}');
assert.equal(run('getExtendedSnapshot(us,regular,now)'), null);
assert.equal(((273.10/272.49-1)*100).toFixed(2), '0.22');
run('us.extSnapshot={price:273.10,time:"2026-11-16 20:15:00",tag:"after"}');
assert.equal(run('getExtendedSnapshot(us,regular,now)'), null);
run('us.extSnapshot={price:273.10,time:"2026-11-16 15:59:00",tag:"after"}');
assert.equal(run('getExtendedSnapshot(us,regular,now)'), null);
run('us.extSnapshot={price:285,time:"2026-11-11 20:01:00",tag:"after"}');
assert.equal(run('getExtendedSnapshot(us,regular,now)'), null);
// Cold browser: all completed histories are present without any localStorage.
assert.equal(storage.size, 0);
for (const [code,price,count] of [['513390',2.38,209],['159655',1.97,209],['159501',2.07,209],['QQQM',272.49,220]]) {
  const rows = JSON.parse(run(`JSON.stringify(combineHistory({code:'${code}',isUsStock:${code==='QQQM'}},[],now))`));
  assert.equal(rows.length, count);
  assert.equal(rows.at(-1)[0], '2026-11-16');
  assert.equal(rows.at(-1)[1], price);
  assert.equal(new Set(rows.map(r=>r[0])).size, count);
  assert(rows.every(r=>r[1]>0 && r[0]<'2026-11-17'));
}
assert.equal(run('combineHistory(us,[],new Date("2026-11-16T19:59:00Z")).at(-1)[0]'), '2026-11-13');
const navCache = vm.runInContext('(' + html.match(/const PUBLISHED_NAV_CACHE = (\{[\s\S]*?\});/)[1] + ')', vm.createContext());
const datedNavCache = vm.runInNewContext('(' + html.match(/const DATED_PUBLISHED_NAV_CACHE = (\{[\s\S]*?\});/)[1] + ')');
const navForDate = (code,date) => datedNavCache[code].filter(row=>row[0]<=date).at(-1)?.[1];
for (const [code,nav12,nav13,nav25] of [['513390',2.1238,2.0974,1.9536],['159655',1.8438,1.837,1.7454],['159501',1.7778,1.7555,1.6349]]) {
  assert.equal(vm.runInNewContext('(' + html.match(/const DATED_PUBLISHED_NAV_CACHE = (\{[\s\S]*?\});/)[1] + ')')[code].find(r=>r[0]==='2026-11-25')[1],nav25);
  // Latest verified valuation is the dated table tail disclosed by the 12/10 audit; earlier values stay verified.
  const latestDatedNav = Array.from(datedNavCache[code].at(-1));
  assert.equal(navCache[code].date,latestDatedNav[0]);
  assert.equal(navCache[code].nav,latestDatedNav[1]);
  assert.deepEqual(latestDatedNav,[navCache[code].date,navCache[code].nav]);
  const rows = JSON.parse(run(`JSON.stringify(getStaticHistory({code:'${code}'}))`));
  for(const [date,nav] of [['2026-11-12',nav12],['2026-11-13',nav13]]) {
    const row=rows.find(r=>r[0]===date);
    assert(Math.abs(row[2]-(row[1]/nav-1)*100)<1e-9);
  }
  assert.equal(run(`isIopvCurrent({isUsStock:false},${nav13},"2026-11-13 15:00:00",now)`),false);
}
assert.equal(run('isIopvCurrent(cn,2.0411,"2026-11-17 09:30:00",now)'),false);
assert.equal(run('isIopvCurrent(cn,0,"2026-11-17 10:10:00",now)'),false);
assert.equal(run('isIopvCurrent(cn,1.8791,"2026-11-23 15:10:00",new Date("2026-11-23T07:12:00Z"))'),false);
assert.equal(run('isIopvCurrent(cn,1.8791,"2026-11-23 14:59:00",new Date("2026-11-23T06:59:30Z"))'),true);
assert.equal(run('readIopvArchive(us,now).length'),0);
// Verified close patrol persists today's closes and actual IOPV without browser storage.
run('var closeNow=new Date("2026-11-17T07:15:00Z")');
for (const [code,price,iopv] of [['513390',2.351,2.0411],['159655',1.937,1.8016],['159501',2.047,1.7085]]) {
  const rows = JSON.parse(run(`JSON.stringify(combineHistory({code:'${code}',isUsStock:false},[],closeNow))`));
  assert.equal(rows.at(-1)[0],'2026-11-17');
  assert.equal(rows.at(-1)[1],price);
  assert.equal(rows.length,210);
  assert.equal(new Set(rows.map(r=>r[0])).size,rows.length);
  const samples = JSON.parse(run(`JSON.stringify(readIopvArchive({code:'${code}'},closeNow))`));
  assert.equal(samples.at(-1)[0].slice(0,10),'2026-11-17');
  assert.equal(samples.at(-1)[1],price);
  assert.equal(samples.at(-1)[2],iopv);
  assert.equal(JSON.parse(run(`JSON.stringify(combineHistory({code:'${code}',isUsStock:false},[],now))`)).at(-1)[0],'2026-11-16');
}
assert.deepEqual([2.351/2.0411,1.937/1.8016,2.047/1.7085].map(r=>((r-1)*100).toFixed(2)),['15.18','7.52','19.81']);
assert.equal((2.351*202100+1.937*74500-650099).toFixed(0),'-30655');
assert.equal((2.38*202100+1.958*74500-650099).toFixed(0),'-23230');
assert.equal(run('weightedBuyPremium([{amt:150000,prem:9.81},{amt:49500,prem:9.97},{amt:100000,prem:10.47},{amt:100000,prem:9.38},{amt:100000,prem:9.59}]).toFixed(2)'), '9.83');
assert(html.includes("opEl.textContent = openMissing ? '--'"));
assert(html.includes('typeof getExtendedSnapshot'));
assert.equal((html.match(/src="(?:quote-integrity|history-integrity|extended-quotes)\.js\?v=2026\d{4}-[a-z0-9]+"/g)||[]).length,3);
// Cache-busting tags must agree, without freezing a prior patrol date into the tests.
const scriptTags = Array.from(html.matchAll(/(?:quote-integrity|history-integrity|extended-quotes)\.js\?v=([^\"]+)/g), m => m[1]);
assert.equal(scriptTags.length,3);
assert.equal(new Set(scriptTags).size,1);
// This patrol ships 12/29 morning assets; a stale or future version tag must fail loudly.
assert.equal(scriptTags[0],'20261229-morning1');
assert(scriptTags[0].slice(0,8) >= '20261203');
assert(!html.includes('price:684.000'));
assert(html.includes("code:'QQQM', secid:'105.QQQM'") && !html.includes("code:'QQQ', secid:'105.QQQ'"));
assert.equal(run('getStaticHistory({code:"QQQM"}).length'),227);
assert.equal(run('getStaticHistory({code:"QQQ"}).length'),0);
// QQQM is expected; QQQ is not used as a compare target.
assert(/QQQM/.test(html.slice(0,html.indexOf('<script>'))) && !/\bQQQ\b/.test(html.slice(0,html.indexOf('<script>'))));
assert(html.includes('--up:#ef4444') && html.includes('--down:#22c55e'));
// November 19 cold start: completed closes and actual November 18 IOPV require no browser cache.
run('var morningNow=new Date("2026-11-19T02:10:00Z")');
for (const [code,price,count,iopv,nav16,nav17,nav18] of [
  ['513390',2.369,211,2.0261,2.0411,2.0261,2.0342],
  ['159655',1.941,211,1.7822,1.8015,1.7819,1.7779],
  ['159501',2.048,211,1.6959,1.7083,1.6958,1.7026],
  ['QQQM',271.58,222,null,null,null,null]
]) {
  const rows = JSON.parse(run(`JSON.stringify(combineHistory({code:'${code}',isUsStock:${code==='QQQM'}},[],morningNow))`));
  assert.equal(rows.length,count);
  assert.equal(rows.at(-1)[0],'2026-11-18');
  assert.equal(rows.at(-1)[1],price);
  assert.equal(new Set(rows.map(r=>r[0])).size,count);
  assert(!rows.some(r=>r[0]==='2026-11-19'));
  if (code==='QQQM') {
    assert.equal(rows.at(-2)[1],270.42);
    assert(rows.every(r=>r[2]===null));
    continue;
  }
  for (const [date,nav] of [['2026-11-16',nav16],['2026-11-17',nav17],['2026-11-18',nav18]]) {
    const row=rows.find(r=>r[0]===date);
    assert(Math.abs(row[2]-(row[1]/nav-1)*100)<1e-9);
  }
  const samples=JSON.parse(run(`JSON.stringify(readIopvArchive({code:'${code}'},morningNow))`));
  assert.equal(samples.at(-1)[0].slice(0,10),'2026-11-18');
  assert.equal(samples.at(-1)[1],price);
  assert.equal(samples.at(-1)[2],iopv);
  // Published NAV and IOPV are distinct feeds; provenance is explicit even if values ever coincide.
  assert.match(samples.at(-1)[0],/^2026-11-18 15:/);
}
assert.equal(storage.size,0);
// November 20 morning cold start should carry the verified November 19 A-share close and actual close IOPV.
run('var nextMorningNow=new Date("2026-11-20T02:10:00Z")');
for (const [code,price,count,iopv,nav18] of [
  ['513390',2.384,212,2.0343,2.0342],
  ['159655',1.941,212,1.7778,1.7779],
  ['159501',2.056,212,1.7026,1.7026]
]) {
  const rows = JSON.parse(run(`JSON.stringify(combineHistory({code:'${code}',isUsStock:false},[],nextMorningNow))`));
  assert.equal(rows.length,count);
  assert.equal(rows.at(-1)[0],'2026-11-19');
  assert.equal(rows.at(-1)[1],price);
  assert.equal(new Set(rows.map(r=>r[0])).size,count);
  const row = rows.find(r=>r[0]==='2026-11-19');
  assert(Math.abs(row[2]-(price/nav18-1)*100)<1e-9);
  const samples = JSON.parse(run(`JSON.stringify(readIopvArchive({code:'${code}'},nextMorningNow))`));
  assert.equal(samples.at(-1)[0].slice(0,10),'2026-11-19');
  assert.equal(samples.at(-1)[1],price);
  assert.equal(samples.at(-1)[2],iopv);
}
assert.equal(JSON.parse(run('JSON.stringify(combineHistory({code:"QQQM",isUsStock:true},[],nextMorningNow))')).at(-1)[0],'2026-11-19');
// November 23 morning: retain Friday closes and both dated 11/19 and 11/20 NAV references.
run('var mondayMorningNow=new Date("2026-11-23T02:10:00Z")');
for (const [code,price,count,nav19,nav20] of [
  ['513390',2.273,213,1.99,1.8789],
  ['159655',1.854,213,1.7421,1.6800],
  ['159501',1.966,213,1.6655,1.5723]
]) {
  const rows = JSON.parse(run(`JSON.stringify(combineHistory({code:'${code}',isUsStock:false},[],mondayMorningNow))`));
  assert.equal(rows.length,count);
  assert.equal(rows.at(-1)[0],'2026-11-20');
  assert.equal(rows.at(-1)[1],price);
  const withCache = JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory({code:'${code}',isUsStock:false},[],mondayMorningNow),[["2026-11-19",${nav19}],["2026-11-20",${nav20}]]))`));
  const row18 = withCache.find(r=>r[0]==='2026-11-18');
  assert.equal(row18[2],rows.find(r=>r[0]==='2026-11-18')[2]);
  const row19 = withCache.find(r=>r[0]==='2026-11-19');
  const row20 = withCache.find(r=>r[0]==='2026-11-20');
  assert(Math.abs(row19[2]-(row19[1]/nav19-1)*100)<1e-9);
  assert(Math.abs(row20[2]-(price/nav20-1)*100)<1e-9);
}
const qqqmMonday = JSON.parse(run('JSON.stringify(combineHistory(us,[],mondayMorningNow))'));
assert.equal(qqqmMonday.length,224);
assert.equal(qqqmMonday.at(-1)[0],'2026-11-20');
assert.equal(qqqmMonday.at(-1)[1],251.23);
assert.equal(qqqmMonday.at(-2)[1],265.64);
// November 20 close patrol: A-share completed closes and close IOPV samples should both advance to 11-20.
run('var closeNow2=new Date("2026-11-20T07:12:00Z")');
for (const [code,price,iopv,nav18] of [
  ['513390',2.273,2.0342,2.0342],
  ['159655',1.854,1.7779,1.7779],
  ['159501',1.966,1.7026,1.7026]
]) {
  const rows = JSON.parse(run(`JSON.stringify(combineHistory({code:'${code}',isUsStock:false},[],closeNow2))`));
  assert.equal(rows.at(-1)[0],'2026-11-20');
  assert.equal(rows.at(-1)[1],price);
  assert(Math.abs(rows.at(-1)[2]-(price/nav18-1)*100)<1e-9);
  const sample = JSON.parse(run(`JSON.stringify(getArchivedCloseIopv({code:'${code}'},'2026-11-20',closeNow2))`));
  assert.equal(sample[1],price);
  assert.equal(sample[2],iopv);
}
// Non-tradable reference prices must not be archived as a live IOPV premium.
const liveStamp = new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date());
for (const flag of ['suspended','noTrades','missingPrice']) {
  run(`recordIopv({code:'159655',nav:1.7778,navIsLatest:true,navFallbackDate:'${liveStamp}'},{f43:1.944,quoteTime:'${liveStamp}',${flag}:true})`);
  assert.equal(storage.size,0);
}
run(`recordIopv({code:'159655',nav:1.6804,navIsLatest:false,navIsCloseIopv:true,navFallbackDate:'${liveStamp}'},{f43:1.845,quoteTime:'${liveStamp}'})`);
assert.equal(storage.has('etf-iopv-v1-159655'),true);
assert.equal(JSON.parse(storage.get('etf-iopv-v1-159655')).at(-1)[2],1.6804);
storage.clear();
assert.equal(run('recordCompletedClose(cn,{f43:2.369,quoteTime:"2026-11-19 15:10:00",suspended:true},new Date("2026-11-19T07:15:00Z"))'),false);
// Close patrol must survive a cold browser with all quote endpoints unavailable.
for (const [code, price, iopv] of [['513390',2.241,1.8791],['159655',1.845,1.6804],['159501',1.939,1.5724]]) {
  const atClose='new Date("2026-11-23T07:15:00Z")';
  const item=`{code:"${code}",isUsStock:false}`;
  const rows=JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${atClose}))`));
  assert.equal(rows.at(-1)[0],'2026-11-23');
  assert.equal(rows.at(-1)[1],price);
  const observed=JSON.parse(run(`JSON.stringify(readIopvArchive(${item},${atClose}))`));
  assert.equal(observed.at(-1)[0].slice(0,10),'2026-11-23');
  assert.equal(observed.at(-1)[1],price);
  assert.equal(observed.at(-1)[2],iopv);
  assert.equal(run(`combineHistory(${item},[],new Date("2026-11-23T06:59:00Z")).some(r=>r[0]==="2026-11-23")`),false);
}
// November 24 cold start: today's verified closes and timestamped actual IOPV survive endpoint failure.
const patrol = [['513390',2.321,2.0074,'15:21:23'],['159655',1.898,1.7568,'15:21:30'],['159501',2.013,1.6796,'15:21:30']];
const atPatrol = 'new Date("2026-11-24T07:25:00Z")';
for (const [code,price,iopv,time] of patrol) {
  const item = `{code:"${code}",isUsStock:false}`;
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${atPatrol}))`));
  assert.equal(rows.length,215);
  assert.deepEqual(rows.at(-1),['2026-11-24',price,null]);
  assert.equal(new Set(rows.map(r=>r[0])).size,rows.length);
  const sample = JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-11-24",${atPatrol}))`));
  assert.deepEqual(sample,[`2026-11-24 ${time}`,price,iopv]);
  assert.equal(run(`combineHistory(${item},[],new Date("2026-11-24T06:59:00Z")).at(-1)[0]`),'2026-11-23');
  // A later archive response must not appear before it was captured.
  assert.equal(run(`getArchivedCloseIopv(${item},"2026-11-24",new Date("2026-11-24T07:20:00Z"))`),null);
}
// November 25 cold start: verified closes and actual close IOPV cannot depend on browser storage.
const nov25Patrol = [['513390',2.231,1.9667,'15:10:41',13.44],['159655',1.854,1.7476,'15:10:27',6.09],['159501',1.939,1.6461,'15:10:30',17.79]];
for (const [code,price,iopv,time,premium] of nov25Patrol) {
  const item = `{code:"${code}",isUsStock:false}`;
  const now = 'new Date("2026-11-25T07:15:00Z")';
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${now}))`));
  assert.equal(rows.length,216);
  assert.deepEqual(rows.at(-1),['2026-11-25',price,null]);
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-11-25",${now}))`)),[`2026-11-25 ${time}`,price,iopv]);
  assert.equal(run(`getArchivedCloseIopv(${item},"2026-11-25",new Date("2026-11-25T07:05:00Z"))`),null);
  assert.equal(run(`combineHistory(${item},[],new Date("2026-11-25T06:59:00Z")).at(-1)[0]`),'2026-11-24');
  assert.equal(Number(((price/iopv-1)*100).toFixed(2)),premium);
  storage.set('etf-closes-v1-'+code,'[["2026-11-25",99]]');
  assert.equal(run(`combineHistory(${item},[["2026-11-25",88]],${now}).at(-1)[1]`),price);
  storage.clear();
}
for (const instant of ['2026-11-23T22:00:00Z','2026-11-24T07:25:00Z']) {
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(us,[],new Date("${instant}")))`));
  assert.equal(rows.length,225);
  assert.deepEqual(rows.at(-1),['2026-11-23',267.97,null]);
  assert.equal(rows.find(r=>r[0]==='2026-11-19')[1],265.64);
  assert.equal(rows.find(r=>r[0]==='2026-11-20')[1],251.23);
  assert(rows.every(r=>r[2]===null));
}
// 11/25 morning cold start: the completed 11/24 US regular session must be present without any cache.
const qqqmNov25 = JSON.parse(run('JSON.stringify(combineHistory(us,[],new Date("2026-11-25T02:10:00Z")))'));
assert.equal(qqqmNov25.length,226);
assert.deepEqual(qqqmNov25.at(-1),['2026-11-24',262.78,null]);
assert.equal(run('combineHistory(us,[],new Date("2026-11-25T02:10:00Z")).some(r=>r[0]==="2026-11-25")'),false);
// 11/26 cold start: yesterday's US regular close must not depend on a browser being open at 16:00.
const qqqmNov26 = JSON.parse(run('JSON.stringify(combineHistory(us,[],new Date("2026-11-26T02:10:00Z")))'));
assert.equal(qqqmNov26.length,227);
assert.deepEqual(qqqmNov26.at(-1),['2026-11-25',261.05,null]);
assert.equal(run('combineHistory(us,[],new Date("2026-11-25T20:30:00Z")).some(r=>r[0]==="2026-11-25")'),false);
assert.deepEqual(JSON.parse(run('JSON.stringify(getStaticHistory(us).at(-1))')),['2026-11-25',261.05,null]);
storage.set('etf-closes-v1-QQQM','[["2026-11-25",999]]');
assert.deepEqual(JSON.parse(run('JSON.stringify(combineHistory(us,[["2026-11-25",888]],new Date("2026-11-26T02:10:00Z")).at(-1))')),['2026-11-25',261.05,null]);
storage.clear();
// Thanksgiving has no new completed US trading session; never fabricate a holiday close.
assert.equal(run('combineHistory(us,[],new Date("2026-11-26T22:10:00Z")).at(-1)[0]'),'2026-11-25');
// Polluted old cache and live rows cannot replace any verified static or latest close.
for (const [code,price] of patrol) {
  const item = `{code:"${code}",isUsStock:false}`;
  const baseline = JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${atPatrol}))`));
  storage.set('etf-closes-v1-'+code,JSON.stringify(baseline.map(r=>[r[0],99,99])));
  const polluted = JSON.parse(run(`JSON.stringify(combineHistory(${item},[["2026-11-24",88,88],["2026-11-16",77,77]],${atPatrol}))`));
  assert.deepEqual(polluted,baseline);
  assert.equal(polluted.at(-1)[1],price);
  storage.clear();
}
storage.set('etf-closes-v1-QQQM',JSON.stringify([['2026-11-19',1],['2026-11-23',2]]));
assert.equal(run(`combineHistory(us,[["2026-11-23",3]],${atPatrol}).at(-1)[1]`),267.97);
storage.clear();
// Only missing dates can be filled by cache; a live sample may update an unverified date.
// The probe is the next trading day after the verified tail, frozen at 15:25 Beijing (session closed,
// but no verified close exists yet), so a newly collected close can never collide with this case.
const cnTail = run('combineHistory(cn,[],new Date("2099-12-31T07:25:00Z")).at(-1)[0]');
const probeCursor = new Date(cnTail + 'T12:00:00Z');
do { probeCursor.setUTCDate(probeCursor.getUTCDate() + 1); }
while (!run(`isChinaTradingDate("${probeCursor.toISOString().slice(0,10)}")`));
const probeDate = probeCursor.toISOString().slice(0,10), probeClock = probeDate + 'T07:25:00Z';
assert.equal(run(`isChinaTradingDate("${probeDate}")`),true);
assert(probeDate > cnTail, `${probeDate} must follow the verified tail ${cnTail}`);
const probeBaseline = JSON.parse(run(`JSON.stringify(combineHistory(cn,[],new Date("${probeClock}")).map(r=>r[0]))`));
assert(!probeBaseline.includes(probeDate), `${probeDate} must not already be a verified close`);
storage.set('etf-closes-v1-513390',JSON.stringify([[probeDate,2.4]]));
assert.equal(run(`combineHistory(cn,[["${probeDate}",2.5]],new Date("${probeClock}")).at(-1)[1]`),2.5);
assert.equal(run(`combineHistory(cn,[],new Date("${probeClock}")).at(-1)[1]`),2.4);
assert.equal(run('combineHistory(cn,[["2026-12-01",9.9]],new Date("2026-12-01T07:25:00Z")).at(-1)[1]'),2.366);
// A verified 12/07 close also rejects cache and live overrides.
assert.equal(run('combineHistory(cn,[["2026-12-07",9.9]],new Date("2026-12-07T07:25:00Z")).at(-1)[1]'),2.318);
storage.clear();
storage.set('etf-closes-v1-513390','{broken');
assert.equal(run(`combineHistory(cn,[],${atPatrol}).at(-1)[1]`),2.321);
storage.clear();
// Execute the actual fetchAll NAV-selection body (not a duplicate of the production rules).
const navStart = html.indexOf('const DATED_PUBLISHED_NAV_CACHE =');
const navEnd = html.indexOf('PORTFOLIO.forEach(p=>{',navStart);
vm.runInContext(html.slice(navStart,navEnd),context);
const selectionStart = html.indexOf('      const tx = txData[p.code];');
const selectionEnd = html.indexOf('      updateNavDisplay(p);',selectionStart);
assert(selectionStart>0 && selectionEnd>selectionStart);
vm.runInContext(`function selectNavForTest(p,txData) {${html.slice(selectionStart,selectionEnd)} return p; }`,context);
const RealDate = Date;
let fixedTime = Date.parse('2026-11-24T07:25:00Z');
context.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [fixedTime])); }
  static now() { return fixedTime; }
};
for (const [code,price,iopv,time] of patrol) {
  const item = `{code:"${code}",isUsStock:false}`;
  const raw = `{f43:${price},f60:${price},f46:${price},f44:${price},f45:${price},f47:1000,iopv:9,quoteTime:"2026-11-24 ${time}"}`;
  // No feed: correctly dated archive remains available, never labelled intraday/latest.
  const archived = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{}))`));
  assert.equal(archived.nav,iopv);
  assert.equal(archived.navIsCloseIopv,true);
  assert.equal(archived.navIsLatest,false);
  assert.equal(archived.navFallbackDate,`2026-11-24 ${time}`);
  // Suspended, no-trade and missing-price responses cannot supply a close IOPV, but a same-day IOPV
  // still gives the reference premium for the frozen (last-close) price.
  for (const invalid of ['status:"S"','f46:0,f44:0,f45:0,f47:0','f43:0']) {
    const result = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${code}":{...${raw},${invalid}}}))`));
    assert.equal(result.nav,9);
    assert.equal(result.navIsHaltIopv,true);
    assert.equal(result.navIsLatest,false);
    assert.equal(result.navIsCloseIopv,false);
    assert.equal(result.navFallbackDate,`2026-11-24 ${time}`);
  }
  // A previous-day response must fall back to the verified close IOPV archive instead.
  const previousDay = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${code}":{...${raw},quoteTime:"2026-11-23 15:21:30"}}))`));
  assert.equal(previousDay.nav,iopv);
  assert.equal(previousDay.navIsHaltIopv,false);
  assert.equal(previousDay.navIsLatest,false);
  assert.equal(previousDay.navFallbackDate,`2026-11-24 ${time}`);
  const valid = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${code}":{...${raw},iopv:${iopv}}}))`));
  assert.equal(valid.nav,iopv);
  assert.equal(valid.navIsCloseIopv,true);
  assert.equal(valid.navIsLatest,false);
  assert.match(run(`quoteNote(${item},createQuoteCandidate(${item},{...${raw},status:"S"},"tencent"))`),/不可成交的参考报价/);
}
// Intraday no-trade/suspension keeps the same-day live IOPV as the reference basis (price is the last close).
fixedTime = Date.parse('2026-11-24T02:10:00Z');
for (const [code,price,iopv] of patrol) {
  const item = `{code:"${code}",isUsStock:false}`;
  const raw = `{f43:${price},f60:${price},f46:${price},f44:${price},f45:${price},f47:1000,iopv:${iopv},quoteTime:"2026-11-24 10:10:00"}`;
  const valid = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${code}":${raw}}))`));
  assert.equal(valid.navIsLatest,true);
  assert.equal(valid.nav,iopv);
  for (const invalid of ['status:"S"','f46:0,f44:0,f45:0,f47:0','f43:0']) {
    const halted = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${code}":{...${raw},${invalid}}}))`));
    assert.equal(halted.navIsLatest,false);
    assert.equal(halted.navIsCloseIopv,false);
    // Otherwise the stale published NAV would overstate the premium by several points.
    assert.equal(halted.navIsHaltIopv,true);
    assert.equal(halted.nav,iopv);
    assert.equal(halted.navFallbackDate,'2026-11-24 10:10:00');
  }
  // A previous-day IOPV is never reused as today's halt reference.
  const staleIopv = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${code}":{...${raw},status:"S",quoteTime:"2026-11-23 15:21:30"}}))`));
  assert.equal(staleIopv.navIsHaltIopv,false);
  assert.equal(staleIopv.nav,navCache[code].nav);
}
// After the close a halted fund keeps the day's last IOPV; a missing one falls back to the dated NAV.
fixedTime = Date.parse('2026-11-25T07:25:00Z');
assert.equal(run('selectNavForTest(cn,{"513390":{...trading,status:"S",iopv:9,quoteTime:"2026-11-25 15:21:23"}}).nav'),9);
assert.equal(run('selectNavForTest(cn,{"513390":{...trading,status:"S",iopv:9,quoteTime:"2026-11-25 15:21:23"}}).navIsCloseIopv'),false);
assert.equal(run('selectNavForTest(cn,{"513390":{...trading,status:"S",iopv:9,quoteTime:"2026-11-25 15:21:23"}}).navIsHaltIopv'),true);
assert.equal(run('selectNavForTest(cn,{"513390":{...trading,status:"S",iopv:null,quoteTime:"2026-11-25 15:21:23"}}).nav'),1.9667);
fixedTime = Date.parse('2026-11-26T07:25:00Z');
assert.equal(run('selectNavForTest(cn,{"513390":{...trading,status:"S",iopv:null,quoteTime:"2026-11-26 15:21:23"}}).nav'),1.9535);
fixedTime = Date.parse('2026-11-27T07:25:00Z');
assert.equal(run('selectNavForTest(cn,{"513390":{...trading,status:"S",iopv:null,quoteTime:"2026-11-27 15:21:23"}}).nav'),1.9538);
context.Date = RealDate;
// A sparse NAV before a price date may be used; later NAVs must never leak backwards.
const sparse=JSON.parse(run('JSON.stringify(buildHistoricalReferenceRows([["2026-11-13",2,8],["2026-11-16",2.38,null],["2026-11-18",2.369,null]],[["2026-11-17",2.0261],["2026-11-15",2.0411]]))'));
assert.equal(sparse[0][2],8);
assert(Math.abs(sparse[1][2]-(2.38/2.0411-1)*100)<1e-9);
assert(Math.abs(sparse[2][2]-(2.369/2.0261-1)*100)<1e-9);
// A script that omits its NAV global cannot silently reuse another fund's data.
context.document.createElement=()=>({remove(){}});
context.document.head={appendChild:script=>script.onload()};
context.window.Data_netWorthTrend=[{x:Date.parse('2026-11-17T00:00:00+08:00'),y:99}];
run('loadOfficialNavHistory(cn)').then(async rows=>{
  assert.equal(rows.length,0);
  assert.equal(context.window.Data_netWorthTrend[0].y,99);
  context.renderStaticHistory=()=>{};
  let rendered;
  context.renderChart=(_item,priceRows)=>{rendered=priceRows;};
  for (const [code,nav19,nav20] of [['513390',1.99,1.8789],['159655',1.7421,1.6800],['159501',1.6655,1.5723]]) {
    await run(`loadHistoryAndRender({code:"${code}",isUsStock:false})`);
    const row19=rendered.find(r=>r[0]==='2026-11-19');
    const row20=rendered.find(r=>r[0]==='2026-11-20');
    assert(Math.abs(row19[2]-(row19[1]/nav19-1)*100)<1e-9);
    assert(Math.abs(row20[2]-(row20[1]/nav20-1)*100)<1e-9);
  }
  // ===== December 3 close: real IOPV, completed closes, dated NAV, comparison-only QQQM =====
const close1202=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/close-2026-12-03.json'),'utf8'));
const c2='new Date("2026-12-03T07:12:00Z")';
const hRun=expression=>vm.runInContext(expression,hu);
assert.deepEqual(close1202.fixedTargets,['513390','159655','159501','QQQM']);
fixedTime=Date.parse('2026-12-03T07:12:00Z');
context.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[fixedTime]));} static now(){return fixedTime;}};
storage.clear();
for(const q of close1202.quotes) {
  const us=q.code==='QQQM';
  const item=`{code:"${q.code}",isUsStock:${us}}`;
  const raw={f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,f48:q.volume*q.price,quoteTime:q.quoteTime};
  const cand=JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent",${c2}))`));
  assert.equal(cand.f43,q.price);
  assert.equal(cand.stale,false);
  assert.equal(cand.noTrades,false);
  const rows=JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${c2}))`));
  assert.equal(rows.length,us?231:222);
  assert.deepEqual(rows.at(-1).slice(0,2),[us?'2026-12-02':'2026-12-03',q.price]);
  const poisoned=JSON.parse(run(`JSON.stringify(combineHistory(${item},[["${rows.at(-1)[0]}",999]],${c2}))`));
  assert.equal(poisoned.at(-1)[1],q.price);
  if(us) {
    assert.equal(run(`readIopvArchive(${item},${c2}).length`),0);
    assert.equal(run(`getStaticHistory(${item}).some(r=>r[2]!==null)`),false);
    const p=JSON.parse(run(`JSON.stringify(selectNavForTest({...${item},nav:null,quote:${JSON.stringify(cand)}},{}))`));
    assert.equal(p.nav,null);
    continue;
  }
  const archived=JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-12-03",${c2}))`));
  assert.deepEqual(archived,[q.quoteTime,q.price,q.iopv]);
  assert.equal(((q.price/q.iopv-1)*100).toFixed(2),q.premium);
  const selected=JSON.parse(run(`JSON.stringify(selectNavForTest({...${item},quote:${JSON.stringify(cand)}},{"${q.code}":${JSON.stringify({...raw,iopv:q.iopv})}}))`));
  assert.equal(selected.nav,q.iopv);
  assert.equal(selected.navIsCloseIopv,true);
  // The fixture preserves NAV known at that patrol; later disclosure updates the retrospective yellow line.
  assert.equal(navForDate(q.code,q.publishedNavDate),q.publishedNav);
  assert.notEqual(selected.nav,q.publishedNav); // Stored as-of snapshot, not an equality-based IOPV classifier.
  const refs=JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[],${c2}),getStaticPublishedNavRows("${q.code}")))`));
  assert(Math.abs(refs.at(-1)[2]-(q.price/navForDate(q.code,refs.at(-1)[0])-1)*100)<1e-9);
  const prior=refs.find(r=>r[0]==='2026-11-27');
  const priorNav=JSON.parse(run(`JSON.stringify(getStaticPublishedNavRows("${q.code}").find(r=>r[0]==='2026-11-27'))`))[1];
  assert(Math.abs(prior[2]-(prior[1]/priorNav-1)*100)<1e-9);
  hRun(`var close2p={code:"${q.code}",quote:${JSON.stringify(cand)},nav:${q.iopv},navIsCloseIopv:true,isCompare:true,trades:[],avgCost:2};applyLive(close2p,close2p.quote,false)`);
  assert.equal(hEl('#px-'+q.code).textContent,q.price.toFixed(3));
  assert.equal(hEl('#op-'+q.code).textContent,q.open.toFixed(3));
  assert.equal(hEl('#hl-'+q.code).textContent,q.high.toFixed(3)+' / '+q.low.toFixed(3));
  assert.match(hEl('#cg-'+q.code).className,/up/);
  assert.match(hEl('#prl-'+q.code).textContent,/收盘溢价率/);
  const missingTrade=JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify({...raw,f47:0,f48:0})},"tencent",${c2}))`));
  hRun(`applyLive({code:"${q.code}",isCompare:true,trades:[],avgCost:2,nav:null},${JSON.stringify(missingTrade)},false)`);
  assert.equal(hEl('#op-'+q.code).textContent,'--');
  assert.equal(hEl('#hl-'+q.code).textContent,'-- / --');
}
const portfolio1202=vm.createContext();
vm.runInContext(html.slice(html.indexOf('const PORTFOLIO ='),navStart),portfolio1202);
const held1202=JSON.parse(vm.runInContext('JSON.stringify(PORTFOLIO.filter(p=>p.totalVol>0).map(p=>({code:p.code,vol:p.totalVol,cost:p.totalAmt})))',portfolio1202));
assert.deepEqual(held1202.map(p=>p.code),close1202.holdings.codes);
const mv1202=held1202.reduce((s,p)=>s+p.vol*close1202.quotes.find(q=>q.code===p.code).price,0);
assert.equal(mv1202,close1202.holdings.marketValue);
assert.equal(held1202.reduce((s,p)=>s+p.cost,0),close1202.holdings.cost);
assert.equal(mv1202-close1202.holdings.cost,close1202.holdings.pnl);
// Lunch retains sampled IOPV but never labels the frozen quote as real-time.
fixedTime=Date.parse('2026-12-02T04:45:00Z');
const lunchRaw={f43:2.375,f60:2.366,f46:2.390,f44:2.395,f45:2.369,f47:100,f48:237.5,iopv:2.0633,quoteTime:'2026-12-02 11:29:59'};
const lunchSelected=JSON.parse(run(`JSON.stringify(selectNavForTest({code:"513390",isUsStock:false},{"513390":${JSON.stringify(lunchRaw)}}))`));
assert.equal(lunchSelected.nav,2.0633);
assert.equal(lunchSelected.navIsLunchIopv,true);
assert.equal(lunchSelected.navIsCloseIopv,false);
const lunchCandidate=JSON.parse(run(`JSON.stringify(createQuoteCandidate({code:"513390",isUsStock:false},${JSON.stringify(lunchRaw)},"tencent",new Date("2026-12-02T04:45:00Z")))`));
hu.lunchItem={...lunchSelected,isCompare:true,trades:[]};
hu.lunchQuote=lunchCandidate;
hRun('applyLive(lunchItem,lunchQuote,false)');
assert.equal(hEl('#nvl-513390').textContent,'午间实采IOPV参考');
assert.equal(hEl('#prl-513390').textContent,'午间参考溢价率');
assert.doesNotMatch(hEl('#pr-513390').className,/live/);
assert.match(hEl('#pr-513390').title,/午间休市.*非实时/);
assert.match(hEl('#qn-513390').textContent,/午间休市.*非实时/);
vm.runInContext(html.slice(html.indexOf('function navTag('),html.indexOf('function updateNavDisplay(')),context);
assert.match(run(`navTag(${JSON.stringify(lunchSelected)})`),/午间实采IOPV参考（非实时）/);
context.Date=RealDate;
storage.clear();
  console.log(`PASS: ${assertionCount} assertions; fixed targets, QQQM own historical closes, verified A-share closes, sampled IOPV vs dated published NAV, poisoned cache, no-trades OHLC, lunch-reference labels, colors and holdings`);
}).catch(error=>{console.error(error);process.exitCode=1;});

// November 26 close: source-verified values survive a cold browser and polluted caches.
for (const [code,price,iopv,time,roundedPremium] of [
  ['513390',2.271,1.9535,'15:09:01','16.25',1.9536],
  ['159655',1.873,1.7456,'15:08:51','7.30',1.7454],
  ['159501',1.964,1.6349,'15:08:39','20.13',1.6349]
]) {
  storage.clear();
  const item = `{code:"${code}",isUsStock:false}`;
  const atClose = 'new Date("2026-11-26T07:20:00Z")';
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${atClose}))`));
  assert.equal(rows.length,217);
  assert.deepEqual(rows.at(-1).slice(0,2),['2026-11-26',price]);
  const observed = JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-11-26",${atClose}))`));
  assert.deepEqual(observed,[`2026-11-26 ${time}`,price,iopv]);
  assert.equal(((price/iopv-1)*100).toFixed(2),roundedPremium);
  assert.equal(run(`getArchivedCloseIopv(${item},"2026-11-26",new Date("2026-11-26T07:00:00Z"))`),null);
  assert.equal(run(`combineHistory(${item},[],new Date("2026-11-26T06:59:00Z")).at(-1)[0]`),'2026-11-25');
  const reference = JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[],${atClose}),getStaticPublishedNavRows("${code}")).at(-1))`));
  const nav26 = {'513390':1.9538,'159655':1.7422,'159501':1.6351}[code];
  assert(Math.abs(reference[2]-(price/nav26-1)*100)<1e-9);
  assert.equal(reference[0],'2026-11-26'); // Equal rounded values do not make published NAV an IOPV observation.
  storage.set('etf-closes-v1-'+code,'[["2026-11-26",99]]');
  assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${item},[["2026-11-26",88]],${atClose}).at(-1))`)),rows.at(-1));
}
storage.clear();
assert(html.includes('<span class="${d.stale ? \'flat\' : cls(d.f170)}">${fmt(price,3)}</span>'));
assert(html.includes('成本盈亏 ${arrow(vsCost)}'));
assert.equal(run('combineHistory(us,[],new Date("2026-11-26T22:00:00Z")).at(-1)[0]'),'2026-11-25');
assert.equal(run('combineHistory(us,[],new Date("2026-11-26T22:00:00Z")).at(-1)[1]'),261.05);

// November 27 close audit: checked quote/IOPV snapshots, fixed identities and cold-cache recovery.
vm.runInContext(html.slice(html.indexOf('const cls = n=>'),html.indexOf('const arrow = n=>')),context);
const closeFixture = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/close-2026-11-27.json'),'utf8'));
assert.deepEqual(closeFixture.fixedTargets,['513390','159655','159501','QQQM']);
assert.deepEqual(JSON.parse(run('JSON.stringify(ETF_TARGET_CODES)')),closeFixture.fixedTargets);
assert(!html.includes('HISTORY_QQQ'));
assert(!html.includes('159941'));
assert(html.includes('cleanupEtfCache();'));
assert(html.includes('接口时间，非成交时间'));
assert(html.includes('参考报价 / 已公布历史净值'));
for (const fixture of closeFixture.quotes) {
  storage.clear();
  const item = {code:fixture.code,isUsStock:fixture.code==='QQQM'};
  const expr = JSON.stringify(item);
  const stamp = 'new Date("2026-11-27T07:25:00Z")';
  const raw = {f43:fixture.price,f60:fixture.previousClose,f46:fixture.open,f44:fixture.high,
    f45:fixture.low,f47:fixture.volume,quoteTime:fixture.quoteTime};
  const candidate = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${expr},${JSON.stringify(raw)},"tencent",${stamp}))`));
  assert.equal(candidate.stale,false);
  assert.equal(candidate.f43,fixture.price);
  assert(Math.abs(candidate.f170-(fixture.price/fixture.previousClose-1)*100)<1e-9);
  assert.equal(run(`cls(${candidate.f170})`),item.isUsStock?'down':'up');
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${expr},[],${stamp}))`));
  assert.equal(rows.length,item.isUsStock?227:218);
  assert.deepEqual(rows.at(-1).slice(0,2),[fixture.quoteTime.slice(0,10),fixture.price]);
  storage.set('etf-closes-v1-'+fixture.code,JSON.stringify([[fixture.quoteTime.slice(0,10),999]]));
  assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${expr},[],${stamp}))`)),rows);
  if (item.isUsStock) {
    storage.set('etf-iopv-v1-QQQM','[["2026-11-27 15:10:00",999,1]]');
    assert.equal(run(`readIopvArchive(${expr},${stamp}).length`),0);
    assert.equal(run(`readIopvArchive({code:"QQQM"},${stamp}).length`),0);
    assert(rows.every(row=>row[2]===null));
    assert.equal(fixture.compareOnly,true);
  } else {
    const observed = JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${expr},"2026-11-27",${stamp}))`));
    assert.deepEqual(observed,[fixture.quoteTime,fixture.price,fixture.iopv]);
    assert.equal(((fixture.price/fixture.iopv-1)*100).toFixed(2),fixture.premium);
    storage.set('etf-iopv-v1-'+fixture.code,JSON.stringify([[fixture.quoteTime,999,999]]));
    assert.deepEqual(JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${expr},"2026-11-27",${stamp}))`)),observed);
    assert.equal(run(`getArchivedCloseIopv(${expr},"2026-11-27",new Date("2026-11-27T06:59:00Z"))`),null);
    const reference = JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${expr},[],${stamp}),getStaticPublishedNavRows("${fixture.code}")).at(-1))`));
    // Retrospective T-date reference must not use a later valuation, nor the older disclosure fixture.
    const navAtDate = JSON.parse(run(`JSON.stringify(getStaticPublishedNavRows("${fixture.code}").filter(r=>r[0]<= "2026-11-27").at(-1))`))[1];
    assert(Math.abs(reference[2]-(fixture.price/navAtDate-1)*100)<1e-9);
  }
  // Synthetic zero-volume mutation of this target's own quote, not another ETF's prices.
  const noTrade = {...raw,f47:0,f48:0};
  assert.equal(run(`createQuoteCandidate(${expr},${JSON.stringify(noTrade)},"tencent",${stamp}).noTrades`),true);
  assert.equal(run(`createQuoteCandidate(${expr},${JSON.stringify(noTrade)},"tencent",${stamp}).stale`),true);
}
storage.clear();
for (const key of ['etf-closes-v1-QQQ','etf-closes-v1-159941','etf-iopv-v1-QQQM','etf-iopv-v1-QQQ','etf-closes-v1-QQQM','etf-closes-v1-513390','unrelated-cache']) storage.set(key,'[]');
run('cleanupEtfCache()');
assert.deepEqual(Array.from(storage.keys()).sort(),['etf-closes-v1-513390','etf-closes-v1-QQQM','unrelated-cache']);
storage.clear();
for (const code of ['QQQ','159941']) {
  assert.equal(run(`createQuoteCandidate({code:"${code}"},usRaw,"tencent",now)`),null);
  assert.equal(run(`combineHistory({code:"${code}"},[["2026-11-25",1]],now).length`),0);
}
assert.equal(run('cls(0)'),'flat');
for (const expression of ['null', 'undefined', 'NaN', 'Infinity', '-Infinity']) {
  assert.equal(run(`cls(${expression})`), 'flat', expression+' must be neutral');
}
assert(html.includes("prEl.textContent=(Math.abs(prem)<1e-6?'':(prem>0?'+':''))+pct(Math.abs(prem)<1e-6?0:prem);"));
assert.equal(run('isUsTradingDate("2026-11-26")'),false);
assert.equal(run('getSessionCloseMinutes(us,"2026-11-27")'),780);
assert.equal(run('getExpectedUsCloseDate(new Date("2026-11-27T17:59:59Z"))'),'2026-11-25');
assert.equal(run('getExpectedUsCloseDate(new Date("2026-11-27T18:00:00Z"))'),'2026-11-27');
assert.equal(run('getExpectedUsCloseDate(new Date("2026-11-30T13:00:00Z"))'),'2026-11-27');
// Synthetic timestamp mutations test the calendar; these values are never rendered as verified prices.
run('var holidayQuote={...usRaw,f43:261.05,f60:262.78,quoteTime:"2026-11-25 16:00:02"}');
assert.equal(run('createQuoteCandidate(us,holidayQuote,"tencent",new Date("2026-11-27T07:25:00Z")).stale'),false);
assert.equal(run('createQuoteCandidate(us,holidayQuote,"tencent",new Date("2026-11-30T13:00:00Z")).stale'),true);
assert.equal(run('createQuoteCandidate(us,{...holidayQuote,quoteTime:"2026-11-26 16:00:02"},"tencent",new Date("2026-11-27T07:25:00Z")).stale'),true);
assert.equal(run('sanitizeHistory(us,[["2026-11-26",999]],new Date("2026-11-27T07:25:00Z")).length'),0);
run('var halfQuote={...holidayQuote,quoteTime:"2026-11-27 13:00:02",stale:false};us.extSnapshot={price:262,time:"2026-11-27 13:15:00",tag:"after"}');
assert.equal(run('recordCompletedClose(us,halfQuote,new Date("2026-11-27T17:59:59Z"))'),false);
assert.equal(run('recordCompletedClose(us,halfQuote,new Date("2026-11-27T18:05:00Z"))'),true);
assert.equal(run('getExtendedSnapshot(us,halfQuote,new Date("2026-11-27T18:20:00Z")).price'),262);
assert.equal(run('recordCompletedClose(cn,{f43:2.344,quoteTime:"2026-11-27 15:40:00"},new Date("2026-11-27T07:40:00Z"))'),false);
storage.clear();
// Out-of-window local rows never become a close IOPV; probe on a date without a verified patrol close.
storage.set('etf-iopv-v1-513390','[["2026-12-10 10:00:00",2.376,1.9538],["2026-12-10 15:40:00",2.376,1.9538]]');
assert.equal(run('getArchivedCloseIopv(cn,"2026-12-10",new Date("2026-12-10T08:00:00Z"))'),null);
assert.deepEqual(JSON.parse(run('JSON.stringify(getArchivedCloseIopv(cn,"2026-12-01",new Date("2026-12-01T08:00:00Z")))')),['2026-12-01 15:16:04',2.366,2.0294]);
storage.clear();

// November 30 morning: the actual halt observations and QQQM early close remain distinct.
const morning = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/morning-2026-11-30.json'),'utf8'));
const morningNow = 'new Date("2026-11-30T02:12:00Z")';
storage.clear();
for (const fixture of morning.quotes) {
  const item = `{code:"${fixture.code}",isUsStock:${fixture.code==='QQQM'}}`;
  const raw = {f43:fixture.price,f60:fixture.previousClose,f46:fixture.open,f44:fixture.high,
    f45:fixture.low,f47:fixture.volume,status:fixture.status,quoteTime:fixture.quoteTime,iopv:fixture.sampledIopv};
  const candidate = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent",${morningNow}))`));
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${morningNow}))`));
  assert.equal(rows.at(-1)[0],'2026-11-27');
  if(fixture.code==='QQQM') {
    assert.equal(rows.length,228);
    assert.equal(rows.at(-1)[1],268.05);
    assert(rows.every(row=>row[2]===null));
    assert.equal(candidate.stale,false);
    assert.equal(candidate.sessionState,'closed');
    assert.match(run(`quoteNote(${item},${JSON.stringify(candidate)})`),/最近常规收盘.*非实时/);
    assert.equal(run('getLatestStaticNavSnapshot("QQQM")'),null);
  } else {
    assert.equal(candidate.suspended,true);
    assert.equal(candidate.noTrades,true);
    assert.equal(candidate.stale,true);
    assert.equal(run(`fmtMetric(${candidate.f46},3)`),'--');
    assert.equal(run(`fmtMetric(${candidate.f44},3)`),'--');
    assert.equal(run(`fmtMetric(${candidate.f45},3)`),'--');
    assert.equal(((fixture.price/fixture.sampledIopv-1)*100).toFixed(2),fixture.premium);
    // Preserve the historical fixture's NAV observation even after newer valuation dates are verified.
    assert.deepEqual(JSON.parse(run(`JSON.stringify(getStaticPublishedNavRows("${fixture.code}").find(r=>r[0]==="${fixture.publishedNavDate}"))`)),[fixture.publishedNavDate,fixture.publishedNav]);
    fixedTime=Date.parse('2026-11-30T02:12:00Z');
    context.Date=class extends RealDate {constructor(...args){super(...(args.length?args:[fixedTime]));} static now(){return fixedTime;}};
    const selected=JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${fixture.code}":${JSON.stringify(raw)}}))`));
    assert.equal(selected.navIsLatest,false);
    assert.equal(selected.navIsHaltIopv,true);
    context.Date=RealDate;
    const reference=JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[],${morningNow}),getStaticPublishedNavRows("${fixture.code}")))`));
    assert(reference.filter(row=>row[0]>='2026-11-03').every(row=>Number.isFinite(row[2])));
  }
}
// Three-column US caches may not bring A-share premiums into QQQM's internal rows.
storage.set('etf-closes-v1-QQQM','[["2026-11-30",270,99]]');
assert.equal(run('combineHistory(us,[],new Date("2026-11-30T22:00:00Z")).at(-1)[2]'),null);
assert.equal(run('sanitizeHistory(us,[["2026-11-30",270,99]],new Date("2026-11-30T22:00:00Z"))[0][2]'),null);
storage.clear();
run('var morningUsRaw={...usRaw,f43:268.05,f60:261.05,quoteTime:"2026-11-27 13:00:01"}');
assert.equal(run('createQuoteCandidate(us,morningUsRaw,"tencent",new Date("2026-11-30T15:00:00Z")).stale'),true);
assert.equal(run('createQuoteCandidate(us,{...morningUsRaw,quoteTime:"2026-11-30 09:55:00"},"tencent",new Date("2026-11-30T15:00:00Z")).stale'),true);
assert.equal(run('createQuoteCandidate(us,{...morningUsRaw,quoteTime:"2026-11-30 09:59:30"},"tencent",new Date("2026-11-30T15:00:00Z")).stale'),false);
// Old halt evidence must not mask valid, newer trading evidence after resumption.
run('var haltRaw={...trading,status:"S",f47:0,quoteTime:"2026-11-30 10:00:00"}; var resumedRaw={...trading,f47:1000,quoteTime:"2026-11-30 10:11:55"};');
assert.equal(run(`inheritCurrentHalt(cn,resumedRaw,haltRaw,${morningNow}).status`),'');
assert.equal(run(`inheritCurrentHalt(cn,resumedRaw,{...haltRaw,quoteTime:"2026-11-30 10:11:50"},${morningNow}).status`),'');
assert.equal(run(`inheritCurrentHalt(cn,{...resumedRaw,quoteTime:"2026-11-30 10:11:40"},{...haltRaw,quoteTime:"2026-11-30 10:11:50"},${morningNow}).status`),'S');
assert(!html.includes('停牌·实时IOPV'));
assert(html.includes('估值时点未提供'));
assert(html.includes('applyLive(p, txQuote, false)'));
assert(html.includes('buildHistoricalReferenceRows(combineHistory(item, []), getStaticPublishedNavRows(item.code), item)'));
// Execute the real DOM renderer: loss of the denominator clears old premium values.
const dom=new Map();
const element=selector=>{
  if(!dom.has(selector)) dom.set(selector,{textContent:'',innerHTML:'',className:'',style:{},classList:{remove(){},add(){}}});
  return dom.get(selector);
};
let archivedCloses=0, archivedIopvs=0;
const ui=vm.createContext({console,validPositive:context.validPositive,isUsEtf:context.isUsEtf,fmt:(n,d)=>Number(n).toFixed(d),
  fmtMetric:context.fmtMetric,quoteNote:context.quoteNote,cls:n=>n>0?'up':n<0?'down':'flat',
  arrow:n=>n>0?'↑':n<0?'↓':'',pct:n=>(n*100).toFixed(2)+'%',
  $:element,recordCompletedClose:()=>archivedCloses++,recordIopv:()=>archivedIopvs++,liveData:{}});
vm.runInContext(html.slice(html.indexOf('function applyLive('),html.indexOf('function applySummary(')),ui);
ui.item={code:'159501',isCompare:true,nav:1.7,navIsLatest:true};
ui.quote={valid:true,f43:2,f60:1.9,f46:2,f44:2,f45:2,f170:5,stale:false};
vm.runInContext('applyLive(item,quote,false)',ui);
assert.equal(archivedCloses,0); assert.equal(archivedIopvs,0);
assert.notEqual(element('#pr-159501').textContent,'');
ui.item.nav=null;
vm.runInContext('applyLive(item,quote)',ui);
assert.match(element('#pr-159501').textContent,/^--/);
assert.equal(element('#pf-159501').style.width,'0%');
assert.equal(element('#plt-159501').textContent,'--');
assert.equal(archivedCloses,1);
// ===== November 30 close audit: real close prints, A-share calendar, IOPV provenance =====
const close1130 = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/close-2026-11-30.json'),'utf8'));
const histSrc = fs.readFileSync(path.join(root,'history-integrity.js'),'utf8');
assert.deepEqual(close1130.fixedTargets,['513390','159655','159501','QQQM']);
assert.deepEqual(JSON.parse(run('JSON.stringify(ETF_TARGET_CODES)')),close1130.fixedTargets);

// --- A-share trading calendar: SSE annual notice + CIIS 2026 closures (weekend make-up workdays never trade).
const cnHolidays = ['2026-01-01','2026-01-02','2026-02-16','2026-02-17','2026-02-18','2026-02-19','2026-02-20',
  '2026-02-23','2026-04-06','2026-05-01','2026-05-04','2026-05-05','2026-06-19','2026-09-25',
  '2026-10-01','2026-10-02','2026-10-05','2026-10-06','2026-10-07'];
assert.equal(cnHolidays.length,19);
for (const d of cnHolidays) {
  assert.equal(run(`isChinaTradingDate("${d}")`),false,`${d} must be a China market holiday`);
  assert.equal(run(`sanitizeHistory({code:"513390",isUsStock:false},[["${d}",2.3]],new Date("2026-11-30T07:10:00Z")).length`),0,`${d} must not enter A-share history`);
}
for (const d of ['2026-10-08','2026-11-27','2026-11-30']) assert.equal(run(`isChinaTradingDate("${d}")`),true,`${d} trades`);
assert.equal(run('isChinaTradingDate("2027-01-04")'),true); // outside the enumerated 2026 table: weekday fallback
for (const d of ['2026-11-28','2026-11-29','2026-10-03']) assert.equal(run(`isChinaTradingDate("${d}")`),false,`${d} weekend`);
assert.equal(run('isChinaTradingDate("")'),false);
assert.equal(run('isChinaTradingDate("2026-13-01")'),false);
assert.equal(run('isChinaTradingTime(new Date("2026-10-01T02:00:00Z"))'),false); // holiday 10:00
assert.equal(run('isChinaTradingTime(new Date("2026-10-08T02:00:00Z"))'),true);  // 10/08 10:00 trades
assert.equal(run('isChinaTradingTime(new Date("2026-11-30T01:20:00Z"))'),false); // 09:20 pre-open
assert.equal(run('isChinaTradingTime(new Date("2026-11-30T04:00:00Z"))'),false); // 12:00 lunch
assert.equal(run('isChinaTradingTime(new Date("2026-11-30T05:31:00Z"))'),true);  // 13:31 afternoon
assert.equal(run('isChinaTradingTime(new Date("2026-11-30T07:10:00Z"))'),false); // 15:10 closed
// A holiday never yields a fresh quote or a live IOPV, even with a same-day-looking stamp.
const holidayRaw = '{f43:2.376,f60:2.344,f46:2.356,f44:2.379,f45:2.336,f47:670267,quoteTime:"2026-10-01 09:59:00"}';
assert.equal(run(`createQuoteCandidate({code:"513390",isUsStock:false},${holidayRaw},"tencent",new Date("2026-10-01T02:00:00Z")).stale`),true);
assert.equal(run('isIopvCurrent({isUsStock:false},2.0041,"2026-10-01 09:59:00",new Date("2026-10-01T02:00:00Z"))'),false);

// --- A-share close semantics: the 15:00 print is a completed session; older intraday ticks are stale.
run('var c30=new Date("2026-11-30T07:10:00Z");'); // 15:10 Beijing
const closeNoteStates = [];
for (const q of close1130.quotes.filter(x=>x.code!=='QQQM')) {
  storage.clear();
  const item = `{code:"${q.code}",isUsStock:false}`;
  const raw = {f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,quoteTime:q.quoteTime};
  const cand = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent",c30))`));
  assert.equal(cand.stale,false,`${q.code} close print must be current`);
  assert.equal(cand.sessionState,'closed',`${q.code} close print is a completed session`);
  assert.equal(cand.f43,q.price);
  assert(Math.abs(cand.f170-(q.price/q.previousClose-1)*100)<1e-9);
  assert.equal(((q.price/q.iopv-1)*100).toFixed(2),q.premium);
  // The close-IOPV note branch must read the fund state (p), not the quote candidate (d).
  run(`var p30_${q.code}={code:"${q.code}",isUsStock:false,navIsCloseIopv:true};`);
  assert.match(run(`quoteNote(p30_${q.code},${JSON.stringify(cand)})`),/当日收盘报价.*收盘IOPV口径.*接口响应时间.*非实时成交/);
  closeNoteStates.push(run(`quoteNote(${item},${JSON.stringify(cand)})`));
  assert.match(closeNoteStates.at(-1),/当日收盘报价（接口响应时间，非实时成交）/);
  assert(!closeNoteStates.at(-1).includes('收盘IOPV口径'));
  // A same-day intraday tick after 15:00 is stale, and never claims a closed session.
  const old = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify({...raw,quoteTime:'2026-11-30 14:00:00'})},"tencent",c30))`));
  assert.equal(old.stale,true,`${q.code} 14:00 tick must be stale at 15:10`);
  assert.equal(old.sessionState,'live');
  assert.match(run(`quoteNote(${item},${JSON.stringify(old)})`),/盘中旧报价.*仅历史参考/);
  // 14:59:59 is still an intraday tick; 15:00:00 is the close.
  assert.equal(run(`createQuoteCandidate(${item},${JSON.stringify({...raw,quoteTime:'2026-11-30 14:59:59'})},"tencent",new Date("2026-11-30T07:00:30Z")).stale`),true);
  assert.equal(run(`createQuoteCandidate(${item},${JSON.stringify({...raw,quoteTime:'2026-11-30 15:00:00'})},"tencent",new Date("2026-11-30T07:00:30Z")).stale`),false);
  // Zero-volume mutation is never a close.
  const noTrade = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify({...raw,f47:0,f48:0})},"tencent",c30))`));
  assert.equal(noTrade.noTrades,true);
  assert.equal(noTrade.stale,true);
  assert.match(run(`quoteNote(${item},${JSON.stringify(noTrade)})`),/昨收兜底.*暂无有效成交/);
}
assert.equal(closeNoteStates.length,3);
storage.clear();

// --- Cold start / cache pollution / published-NAV reference for the four fixed targets.
for (const q of close1130.quotes.filter(x=>x.code!=='QQQM')) {
  storage.clear();
  const item = `{code:"${q.code}",isUsStock:false}`;
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[],c30))`));
  assert.equal(rows.length,close1130.expectedHistory.ashareRows,`${q.code} history rows`);
  assert.deepEqual(rows.at(-1),['2026-11-30',q.price,null]);
  assert.equal(new Set(rows.map(r=>r[0])).size,rows.length);
  assert(rows.every(r=>r[1]>0));
  // Before the close the same day's row must not exist yet.
  assert.equal(run(`combineHistory(${item},[],new Date("2026-11-30T06:59:00Z")).at(-1)[0]`),'2026-11-27');
  assert.equal(run(`combineHistory(${item},[],new Date("2026-11-30T06:59:00Z")).length`),close1130.expectedHistory.ashareRows-1);
  // A polluted same-day cache cannot rewrite the verified close.
  storage.set('etf-closes-v1-'+q.code,'[["2026-11-30",999]]');
  assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${item},[["2026-11-30",888]],c30))`)),rows);
  storage.clear();
  // Historical NAV is revised when a later verified valuation is published; equal rounded premiums never turn NAV into IOPV.
  const ref = JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[],c30),getStaticPublishedNavRows("${q.code}")).at(-1))`));
  assert.equal(ref[0],'2026-11-30');
  assert(Math.abs(ref[2]-(q.price/navForDate(q.code,ref[0])-1)*100)<1e-9);
  assert.equal(((q.price/q.publishedNav-1)*100).toFixed(2),q.navPremium);
  assert.notEqual(ref[2],(q.price/q.iopv-1)*100);
}
// QQQM stays its own series: no 11/30 row, no A-share IOPV, 228 verified rows through 11/27.
storage.clear();
const usItem = '{code:"QQQM",isUsStock:true}';
const usRows1130 = JSON.parse(run(`JSON.stringify(combineHistory(${usItem},[],c30))`));
assert.equal(usRows1130.length,close1130.expectedHistory.usRows);
assert.deepEqual(usRows1130.at(-1),['2026-11-27',268.05,null]);
assert(usRows1130.every(r=>r[2]===null));
assert(!run(`combineHistory(${usItem},[],new Date("2026-11-30T08:00:00Z")).some(r=>r[0]==="2026-11-30")`));
assert.equal(run('readIopvArchive({code:"QQQM"},c30).length'),0);
assert.equal(run('readIopvArchive({code:"QQQM",isUsStock:true},c30).length'),0);
const qqqmFixture = close1130.quotes.find(q=>q.code==='QQQM');
const qqqmCand = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${usItem},${JSON.stringify({f43:qqqmFixture.price,f60:qqqmFixture.previousClose,f46:qqqmFixture.open,f44:qqqmFixture.high,f45:qqqmFixture.low,f47:qqqmFixture.volume,quoteTime:qqqmFixture.quoteTime})},"tencent",c30))`));
assert.equal(qqqmCand.stale,false);
assert.equal(qqqmCand.sessionState,'closed');
assert.equal(qqqmCand.f43,268.05);
assert.match(run(`quoteNote(${usItem},${JSON.stringify(qqqmCand)})`),/最近常规收盘.*非实时/);
// The confirmed after-hours snapshot is used only against its own dated regular close.
run(`us.extSnapshot={price:${qqqmFixture.extended.price},time:"${qqqmFixture.extended.time}",tag:"${qqqmFixture.extended.tag}"}`);
const extSnap = JSON.parse(run(`JSON.stringify(getExtendedSnapshot(us,${JSON.stringify(qqqmCand)},c30))`));
assert.equal(extSnap,null); // Prior Friday after-hours response is not Monday's session.
run('us.extSnapshot=null');

// --- IOPV provenance: verified patrol close wins by date; intraday samples survive; nothing >=15:35 is a close.
storage.clear();
storage.set('etf-iopv-v1-513390','[["2026-11-30 10:11:52",2.344,2.0041],["2026-11-30 15:30:00",2.376,9],["2026-11-30 16:00:00",2.376,9]]');
const arcNow = 'new Date("2026-11-30T08:10:00Z")'; // 16:10 Beijing
const arc = JSON.parse(run(`JSON.stringify(readIopvArchive(cn,${arcNow}))`));
assert(!arc.some(r=>r[0]==='2026-11-30 15:30:00'),'15:30 local row must not overwrite the verified close');
assert(!arc.some(r=>r[0]==='2026-11-30 16:00:00'),'rows after 15:35 are never close IOPV');
assert(arc.some(r=>r[0]==='2026-11-30 10:11:52'),'intraday samples are retained');
assert.deepEqual(JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(cn,"2026-11-30",${arcNow}))`)),['2026-11-30 15:07:40',2.376,2.0041]);
// A not-yet-captured close is not visible earlier in the day.
assert.equal(run('getArchivedCloseIopv(cn,"2026-11-30",new Date("2026-11-30T06:59:00Z"))'),null);
// Verified beats an identical-timestamp polluted row on an older date too.
storage.clear();
storage.set('etf-iopv-v1-513390','[["2026-11-27 15:09:16",999,999]]');
assert.deepEqual(JSON.parse(run('JSON.stringify(getArchivedCloseIopv(cn,"2026-11-27",new Date("2026-11-30T08:10:00Z")))')),['2026-11-27 15:09:16',2.344,1.9538]);
storage.clear();
for (const q of close1130.quotes.filter(x=>x.code!=='QQQM')) {
  const archived = JSON.parse(run(`JSON.stringify(getArchivedCloseIopv({code:"${q.code}",isUsStock:false},"2026-11-30",${arcNow}))`));
  assert.deepEqual(archived,[q.quoteTime,q.price,q.iopv]);
}
storage.clear();

// --- recordIopv(item,quote,now): explicit time, same-day only, 3-minute freshness, 09:30–15:35 window.
assert(null !== histSrc.match(/function recordIopv\(item, quote, now = new Date\(\)\)/));
const okIopvItem = '{code:"159655",nav:1.7684,navIsLatest:true,navFallbackDate:"2026-11-30 14:30:00"}';
const okIopvQuote = '{f43:1.929,quoteTime:"2026-11-30 14:30:00"}';
run(`recordIopv(${okIopvItem},${okIopvQuote},new Date("2026-11-30T06:31:00Z"))`);
assert.equal(storage.has('etf-iopv-v1-159655'),true);
assert(JSON.parse(storage.get('etf-iopv-v1-159655')).some(r=>r[0]==='2026-11-30 14:30:00'&&r[1]===1.929&&r[2]===1.7684));
// The archived NAV always comes from item.nav, never from a quote-level iopv field.
run(`recordIopv(${okIopvItem},{f43:1.929,quoteTime:"2026-11-30 14:30:00",iopv:9.999},new Date("2026-11-30T06:31:00Z"))`);
assert.equal(JSON.parse(storage.get('etf-iopv-v1-159655')).at(-1)[2],1.7684);
storage.clear();
// Stale freshness (40 minutes) is rejected even for a valid same-day sample.
run(`recordIopv(${okIopvItem},${okIopvQuote},new Date("2026-11-30T07:10:00Z"))`);
assert.equal(storage.size,0);
// Non-trading day, previous day, out-of-window times and broken NAV timestamps are all rejected.
const rejectCases = [
  ['{code:"159655",nav:1.7684,navIsLatest:true,navFallbackDate:"2026-10-01 14:30:00"}','{f43:1.929,quoteTime:"2026-10-01 14:30:00"}','new Date("2026-10-01T06:31:00Z")'],
  ['{code:"159655",nav:1.7684,navIsLatest:true,navFallbackDate:"2026-11-29 14:30:00"}','{f43:1.929,quoteTime:"2026-11-29 14:30:00"}','new Date("2026-11-30T06:31:00Z")'],
  ['{code:"159655",nav:1.7684,navIsLatest:true,navFallbackDate:"2026-11-30 16:00:00"}','{f43:1.929,quoteTime:"2026-11-30 16:00:00"}','new Date("2026-11-30T08:01:00Z")'],
  ['{code:"159655",nav:1.7684,navIsLatest:true,navFallbackDate:"2026-11-30 09:00:00"}','{f43:1.929,quoteTime:"2026-11-30 09:00:00"}','new Date("2026-11-30T01:01:00Z")'],
  ['{code:"159655",nav:1.7684,navIsLatest:true,navFallbackDate:"not-a-date"}','{f43:1.929,quoteTime:"2026-11-30 14:30:00"}','new Date("2026-11-30T06:31:00Z")'],
  ['{code:"159655",nav:NULL_NAV,navIsLatest:true,navFallbackDate:"2026-11-30 14:30:00"}','{f43:1.929,quoteTime:"2026-11-30 14:30:00"}','new Date("2026-11-30T06:31:00Z")'],
  ['{code:"159655",nav:1.9538,navIsLatest:false,navIsCloseIopv:false,navFallbackDate:"2026-11-30 14:30:00"}','{f43:1.929,quoteTime:"2026-11-30 14:30:00"}','new Date("2026-11-30T06:31:00Z")'],
  [okIopvItem,'{f43:1.929,quoteTime:"2026-11-30 14:30:00",stale:true}','new Date("2026-11-30T06:31:00Z")'],
  [okIopvItem,'{f43:1.929,quoteTime:"2026-11-30 14:30:00",noTrades:true}','new Date("2026-11-30T06:31:00Z")'],
  [okIopvItem,'{f43:1.929,quoteTime:"2026-11-30 14:30:00",missingPrice:true}','new Date("2026-11-30T06:31:00Z")'],
  [okIopvItem,'{f43:1.929,quoteTime:"2026-11-30 14:30:00",suspended:true}','new Date("2026-11-30T06:31:00Z")'],
  [okIopvItem,'{f43:0,quoteTime:"2026-11-30 14:30:00"}','new Date("2026-11-30T06:31:00Z")'],
  // Malformed and non-calendar quote timestamps are rejected before any archive write.
  [okIopvItem,'{f43:1.929,quoteTime:"2026-11-30 14:30"}','new Date("2026-11-30T06:31:00Z")'],
  [okIopvItem,'{f43:1.929,quoteTime:"2026-13-45 14:30:00"}','new Date("2026-11-30T06:31:00Z")']
];
for (const [itemExpr, quoteExpr, nowExpr] of rejectCases) {
  storage.clear();
  run(`recordIopv(${String(itemExpr).replace('NULL_NAV','null')},${quoteExpr},${nowExpr})`);
  assert.equal(storage.size,0,`recordIopv must reject ${quoteExpr} ${nowExpr}`);
}
// A future-dated quote cannot be archived ahead of time.
storage.clear();
run(`recordIopv(${okIopvItem},{f43:1.929,quoteTime:"2026-11-30 14:30:00"},new Date("2026-11-30T06:00:00Z"))`);
assert.equal(storage.size,0);
// QQQM can never enter the A-share IOPV archive.
run('recordIopv({code:"QQQM",isUsStock:true,nav:1,navIsLatest:true},' + okIopvQuote + ',new Date("2026-11-30T06:31:00Z"))');
assert.equal(storage.size,0);
storage.clear();

// December 1 morning: QQQM regular close must survive a cold browser and polluted cache.
const usNextMorn = 'new Date("2026-12-01T02:08:00Z")';
const usPre1130 = 'new Date("2026-11-30T20:59:00Z")';
for (const instant of ['new Date("2026-11-30T22:00:00Z")', usNextMorn]) {
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${usItem},[],${instant}))`));
  assert.equal(rows.length,229);
  assert.deepEqual(rows.at(-1),['2026-11-30',270.85,null]);
  assert.equal(rows.at(-2)[0],'2026-11-27');
  assert(rows.every(r=>r[2]===null));
}
assert.equal(run(`combineHistory(${usItem},[],${usPre1130}).length`),228);
assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${usItem},[],${usPre1130}).at(-1))`)),['2026-11-27',268.05,null]);
storage.set('etf-closes-v1-QQQM','[["2026-11-30",999]]');
assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${usItem},[["2026-11-30",888]],${usNextMorn}).at(-1))`)),['2026-11-30',270.85,null]);
storage.clear();
const qqqm1130Raw = '{f43:270.85,f60:268.05,f46:270.07,f44:272.5,f45:269.04,quoteTime:"2026-11-30 16:00:01"}';
assert.equal(run(`recordCompletedClose(${usItem},${qqqm1130Raw},${usNextMorn})`),true);
assert.deepEqual(JSON.parse(storage.get('etf-closes-v1-QQQM')).at(-1),['2026-11-30',270.85]);
assert.equal(run(`recordCompletedClose(${usItem},{f43:271.47,f60:268.05,f46:270.07,f44:272.5,f45:269.04,quoteTime:"2026-11-30 20:01:00"},${usNextMorn})`),false);
assert(!run(`combineHistory(${usItem},[],${usNextMorn}).some(r=>r[1]===271.47)`));
const cand1130 = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${usItem},${qqqm1130Raw},"tencent",${usNextMorn}))`));
assert.equal(cand1130.stale,false);
assert.equal(cand1130.sessionState,'closed');
assert.equal(cand1130.f43,270.85);
run('us.extSnapshot={price:271.47,time:"2026-11-30 20:01:00",tag:"after"}');
const ext1130 = JSON.parse(run(`JSON.stringify(getExtendedSnapshot(us,${JSON.stringify(cand1130)},${usNextMorn}))`));
assert.equal(ext1130,null); // 20:01 ET is outside the open 16:00–20:00 window.
run('us.extSnapshot=null');
assert.equal(run(`readIopvArchive({code:"QQQM",isUsStock:true},${usNextMorn}).length`),0);
assert.equal(run('getStaticHistory({code:"QQQM"}).at(-1)[0]'),'2026-11-25');
storage.clear();

// December 2 morning: QQQM must cold-start with its own 12/01 regular close and keep extended data separate.
const usMorning1202 = 'new Date("2026-12-02T02:08:00Z")';
const qqqm1201Raw = '{f43:275.85,f60:270.85,f46:272.36,f44:276.30,f45:271.58,f47:4213457,quoteTime:"2026-12-01 16:00:01"}';
const rows1202 = JSON.parse(run(`JSON.stringify(combineHistory(${usItem},[],${usMorning1202}))`));
assert.equal(rows1202.length,230);
assert.deepEqual(rows1202.at(-1),['2026-12-01',275.85,null]);
assert.equal(rows1202.at(-2)[0],'2026-11-30');
storage.set('etf-closes-v1-QQQM','[["2026-12-01",999]]');
assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${usItem},[["2026-12-01",888]],${usMorning1202}).at(-1))`)),['2026-12-01',275.85,null]);
storage.clear();
assert.equal(run(`recordCompletedClose(${usItem},${qqqm1201Raw},${usMorning1202})`),true);
assert.deepEqual(JSON.parse(storage.get('etf-closes-v1-QQQM')).at(-1),['2026-12-01',275.85]);
assert.equal(run(`recordCompletedClose(${usItem},{f43:275.85,f60:270.85,f46:272.36,f44:276.30,f45:271.58,f47:4213457,quoteTime:"2026-12-01 20:01:00"},${usMorning1202})`),false);
const cand1201 = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${usItem},${qqqm1201Raw},"tencent",${usMorning1202}))`));
assert.equal(cand1201.stale,false);
assert.equal(cand1201.sessionState,'closed');
assert.equal(cand1201.f43,275.85);
run('us.extSnapshot={price:275.85,time:"2026-12-01 20:01:00",tag:"after"}');
const ext1201 = JSON.parse(run(`JSON.stringify(getExtendedSnapshot(us,${JSON.stringify(cand1201)},${usMorning1202}))`));
assert.equal(ext1201,null); // A previous/off-window response must not appear as current.
run('us.extSnapshot=null');
assert.equal(run('readIopvArchive({code:"QQQM",isUsStock:true},new Date("2026-12-02T02:08:00Z")).length'),0);
storage.clear();

// ===== December 1 close audit: 513390 halted 09:30-10:30 then resumed; the 15:16 print is the close =====
const close1201 = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/close-2026-12-01.json'),'utf8'));
const c1 = 'new Date("2026-12-01T07:20:00Z")'; // 15:20 Beijing, after the 15:16 close prints
storage.clear();
for (const q of close1201.quotes.filter(x=>x.code!=='QQQM')) {
  const item = `{code:"${q.code}",isUsStock:false}`;
  const raw = {f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,quoteTime:q.quoteTime};
  const cand = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent",${c1}))`));
  assert.equal(cand.stale,false,`${q.code} 12/01 close print must be current`);
  assert.equal(cand.sessionState,'closed');
  assert.equal(cand.f43,q.price);
  assert(Math.abs(cand.f170-(q.price/q.previousClose-1)*100)<1e-9);
  assert.equal(((q.price/q.iopv-1)*100).toFixed(2),q.premium);
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${c1}))`));
  assert.equal(rows.length,close1201.expectedHistory.ashareRows,`${q.code} history rows`);
  assert.deepEqual(rows.at(-1),['2026-12-01',q.price,null]);
  assert.deepEqual(rows.at(-2),['2026-11-30',close1130.quotes.find(x=>x.code===q.code).price,null]);
  assert.equal(run(`combineHistory(${item},[],new Date("2026-12-01T06:59:00Z")).at(-1)[0]`),'2026-11-30');
  storage.set('etf-closes-v1-'+q.code,'[["2026-12-01",999]]');
  assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${item},[["2026-12-01",888]],${c1}))`)),rows);
  storage.clear();
  // The verified close IOPV is the actual sample, never the published NAV.
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-12-01",${c1}))`)),[q.quoteTime,q.price,q.iopv]);
  const ref = JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[],${c1}),getStaticPublishedNavRows("${q.code}")).at(-1))`));
  assert.equal(ref[0],'2026-12-01');
  assert(Math.abs(ref[2]-(q.price/navForDate(q.code,ref[0])-1)*100)<1e-9);
  assert.equal(((q.price/q.publishedNav-1)*100).toFixed(2),q.navPremium);
  assert.notEqual(ref[2],(q.price/q.iopv-1)*100);
}
// QQQM keeps its own series and its 11/30 close; the A-share 12/01 rows never leak into it.
assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${usItem},[],${c1}))`)).at(-1),['2026-11-30',270.85,null]);
assert.equal(run(`combineHistory(${usItem},[],${c1}).length`),close1201.expectedHistory.usRows);
assert(!run(`combineHistory(${usItem},[],${c1}).some(r=>r[0]==='2026-12-01')`));
assert.equal(run('readIopvArchive({code:"QQQM",isUsStock:true},new Date("2026-12-01T07:20:00Z")).length'),0);
assert.equal(run('getStaticHistory({code:"QQQM"}).at(-1)[0]'),'2026-11-25');
storage.clear();

// Market-value description must disclose mixed live/reference prices and missing holdings.
const sumDom = new Map();
const sEl = sel => { if(!sumDom.has(sel)) sumDom.set(sel,{textContent:'',innerHTML:'',className:'',title:'',style:{}}); return sumDom.get(sel); };
const sum = vm.createContext({console, $:sEl, validPositive:context.validPositive, fmt:(n,d)=>Number(n).toFixed(d), fmtInt:n=>Number(n).toFixed(0),
  pct:n=>(n*100).toFixed(2)+'%', cls:n=>n>0?'up':n<0?'down':'flat', arrow:n=>n>0?'▲ ':'▼ ',
  PORTFOLIO:[{code:'513390',isCompare:false,totalVol:202100,totalAmt:499500,avgCost:2.4715},
             {code:'159655',isCompare:false,totalVol:74500,totalAmt:150599,avgCost:2.0215}],
  liveData:{'513390':{valid:true,price:2.376,f43:2.376,stale:true,suspended:true,sessionState:'closed'},
            '159655':{valid:true,price:1.924,f43:1.924,stale:false,sessionState:'live'}}});
vm.runInContext(html.slice(html.indexOf('function applySummary('),html.indexOf('/* ============ 刷新逻辑')),sum);
vm.runInContext('applySummary()',sum);
assert.equal(sEl('#s-mktsub').textContent,'1只实时 + 1只参考价 × 份额');
assert.match(sEl('#s-pnl').innerHTML,/含参考报价估算/);
assert.equal(sEl('#s-mkt').textContent,'623528');
sum.liveData['513390'].stale=false; sum.liveData['513390'].suspended=false; sum.liveData['513390'].sessionState='live';
vm.runInContext('applySummary()',sum);
assert.equal(sEl('#s-mktsub').textContent,'实时现价 × 份额');
// A completed session print is labelled as a closing price, never as a real-time quote.
sum.liveData['513390'].sessionState='closed'; sum.liveData['159655'].sessionState='closed';
vm.runInContext('applySummary()',sum);
assert.equal(sEl('#s-mktsub').textContent,'收盘价 × 份额');
sum.liveData['513390'].sessionState='live'; sum.liveData['159655'].sessionState='live';
sum.liveData['513390'].stale=true; sum.liveData['159655'].stale=true;
vm.runInContext('applySummary()',sum);
assert.equal(sEl('#s-mktsub').textContent,'参考价 × 份额（无实时报价）');
delete sum.liveData['159655'];
vm.runInContext('applySummary()',sum);
assert.equal(sEl('#s-mkt').textContent,'--');
assert.equal(sEl('#s-mktsub').textContent,'报价不完整，暂不计算');

// December 1 suspension: same-day sampled IOPV is reference, never tradable/live.
const haltDom = new Map();
const hEl = sel => { if(!haltDom.has(sel)) haltDom.set(sel,{textContent:'',innerHTML:'',className:'',title:'',style:{},classList:{remove(){},add(){}}}); return haltDom.get(sel); };
const hu = vm.createContext({console,validPositive:context.validPositive,isUsEtf:context.isUsEtf,fmt:(n,d)=>Number(n).toFixed(d),fmtInt:n=>Number(n).toFixed(0),
  fmtMetric:context.fmtMetric,quoteNote:context.quoteNote,tradeProfit:context.tradeProfit,weightedBuyPremium:context.weightedBuyPremium,
  cls:n=>n>0?'up':n<0?'down':'flat',arrow:n=>n>0?'↑':n<0?'↓':'',pct:n=>(n*100).toFixed(2)+'%',
  $:hEl,recordCompletedClose:()=>{},recordIopv:()=>{},liveData:{}});
vm.runInContext(html.slice(html.indexOf('function applyLive('),html.indexOf('function applySummary(')),hu);
hu.item={code:'513390',isUsStock:false,nav:2.0294,navIsHaltIopv:true,navFallbackDate:'2026-12-01 10:08:34',
  avgCost:2.4715,totalAmt:499500,totalVol:202100,trades:[{date:'9月24日',amt:150000,vol:59800,cost:2.506,prem:9.81}]};
hu.quote=JSON.parse(run('JSON.stringify(createQuoteCandidate({code:"513390",isUsStock:false},{f43:2.376,f60:2.376,f46:0,f44:0,f45:0,f47:0,status:"S",quoteTime:"2026-12-01 10:08:34"},"tencent",new Date("2026-12-01T02:09:00Z")))'));
vm.runInContext('applyLive(item,quote,false)',hu);
assert.match(hEl('#hp-513390').innerHTML,/停牌参考/);
assert.doesNotMatch(hEl('#hp-513390').innerHTML,/昨收估算/);
assert.match(hEl('#hp-513390').title,/参考报价/);
assert.equal(hEl('#op-513390').textContent,'--');
assert.equal(hEl('#hl-513390').textContent,'-- / --');
assert.equal(hEl('#px-513390').className,'price');
assert.equal(hEl('#prl-513390').textContent,'参考溢价率');
assert.doesNotMatch(hEl('#pr-513390').className,/live/);
assert.equal(hEl('#pr-513390').textContent,'+17.08%');
hu.item={...hu.item,code:'159655',nav:1.7797,navIsLatest:true,navIsHaltIopv:false,trades:[]};
hu.quote=JSON.parse(run('JSON.stringify(createQuoteCandidate({code:"159655",isUsStock:false},{f43:1.924,f60:1.929,f46:1.925,f44:1.926,f45:1.920,f47:153070,quoteTime:"2026-12-01 10:08:51"},"tencent",new Date("2026-12-01T02:09:00Z")))'));
vm.runInContext('applyLive(item,quote,false)',hu);
assert.equal(hEl('#op-159655').textContent,'1.925');
assert.equal(hEl('#hl-159655').textContent,'1.926 / 1.920');
assert.match(hEl('#cg-159655').className,/down/);
assert.match(hEl('#prl-159655').textContent,/实时溢价率/);
for(const [code,nav] of [['513390',2.0292],['159655',1.7798],['159501',1.6984]]) {
  const navRows=JSON.parse(run(`JSON.stringify(getStaticPublishedNavRows("${code}"))`));
  assert.deepEqual(navRows.at(-1),[navCache[code].date,navCache[code].nav]);
  const refs=JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory({code:"${code}",isUsStock:false},[],${usNextMorn}),getStaticPublishedNavRows("${code}")))`));
  assert.equal(refs.at(-1)[0],'2026-11-30');
  assert(Math.abs(refs.at(-1)[2]-(refs.at(-1)[1]/nav-1)*100)<1e-9);
}
storage.clear();

// December 4 morning: cold-start must not depend on a particular browser's close cache.
const morning1204 = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/morning-2026-12-04.json'),'utf8'));
const m4 = `new Date(${JSON.stringify(morning1204.auditTime)})`;
for (const q of morning1204.quotes) {
  storage.clear();
  const item = `{code:"${q.code}",isUsStock:${q.code==='QQQM'}}`;
  const raw = {f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,status:q.status,quoteTime:q.quoteTime};
  const candidate = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent",${m4}))`));
  assert.equal(candidate.f43,q.price);
  assert.equal(candidate.stale,q.status==='S');
  assert.equal(candidate.noTrades,q.status==='S');
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${m4}))`));
  assert.equal(rows.length,q.code==='QQQM'?232:222);
  assert.deepEqual(rows.at(-1),['2026-12-03',q.code==='QQQM'?276.83:({513390:2.394,159655:1.954,159501:2.049})[q.code],null]);
  if (q.code==='QQQM') {
    assert.equal(candidate.sessionState,'closed');
    assert.match(run(`quoteNote(${item},${JSON.stringify(candidate)})`),/最近常规收盘.*非实时成交/);
    assert(rows.every(row=>row[2]===null));
    storage.set('etf-closes-v1-QQQM','[["2026-12-03",999]]');
    assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${item},[["2026-12-03",888]],${m4}).at(-1))`)),['2026-12-03',276.83,null]);
    assert.equal(run(`getArchivedCloseIopv(${item},"2026-12-03",${m4})`),null);
    assert.equal(run(`combineHistory(${item},[],new Date("2026-12-03T20:59:00Z")).at(-1)[0]`),'2026-12-02');
  } else {
    assert.equal(((q.price/q.iopv-1)*100).toFixed(2),q.premium);
    assert.equal(run(`isIopvCurrent(${item},${q.iopv},${JSON.stringify(q.quoteTime)},${m4})`),true);
    if (q.status==='S') {
      // 停牌时源值为 0：不得伪造成价格，UI 必须显示为空。
      assert.equal(candidate.f46,0);
      assert.equal(candidate.f44,0);
      assert.equal(candidate.f45,0);
      assert.equal(run('fmtMetric(' + candidate.f46 + ',3)'),'--');
      assert.equal(run('fmtMetric(' + candidate.f44 + ',3)'),'--');
      assert.equal(run('fmtMetric(' + candidate.f45 + ',3)'),'--');
      assert.match(run(`quoteNote(${item},${JSON.stringify(candidate)})`),/停牌中.*非成交时间/);
    }
  }
}
storage.clear();
// Noon must reject frozen opening quotes, retain valid morning-close quotes, then resume age checks at 13:00.
const noonRaw='{f43:1.963,f60:1.954,f46:1.957,f44:1.967,f45:1.957,f47:128690,quoteTime:"2026-12-04 09:31:05"}';
for (const at of ['2026-12-04T04:00:00Z','2026-12-04T04:30:00Z']) {
  assert.equal(run(`createQuoteCandidate({code:"159655",isUsStock:false},${noonRaw},"tencent",new Date("${at}")).stale`),true);
  assert.equal(run(`createQuoteCandidate({code:"159655",isUsStock:false},{...${noonRaw},quoteTime:"2026-12-04 11:29:59"},"tencent",new Date("${at}")).stale`),false);
}
assert.equal(run(`createQuoteCandidate({code:"159655",isUsStock:false},{...${noonRaw},quoteTime:"2026-12-04 13:00:00"},"tencent",new Date("2026-12-04T04:00:00Z")).stale`),true);
assert.equal(run(`createQuoteCandidate({code:"159655",isUsStock:false},{...${noonRaw},quoteTime:"2026-12-04 11:29:59"},"tencent",new Date("2026-12-04T05:00:00Z")).stale`),true);
// Empty metrics are neutral, explained, and never manufactured as zero; a resumed quote resets styling.
assert.equal(hEl('#op-513390').style.color,'var(--txt3)');
assert.equal(hEl('#hl-513390').style.color,'var(--txt3)');
assert.equal(hEl('#op-513390').title,'停牌中');
assert.equal(hEl('#op-159655').style.color,'');
hu.quote={...hu.quote,f60:0,f46:null,f44:null,f45:null,stale:false};
vm.runInContext('applyLive(item,quote,false)',hu);
assert.equal(hEl('#pc-159655').textContent,'--');
assert.equal(hEl('#pc-159655').title,'源未提供昨收');
assert.equal(hEl('#op-159655').textContent,'--');
assert.equal(hEl('#op-159655').title,'源未提供今开');
assert.equal(hEl('#op-159655').style.color,'var(--txt3)');
assert.equal(hEl('#hl-159655').textContent,'-- / --');
assert.equal(hEl('#hl-159655').style.color,'var(--txt3)');
hu.quote={...hu.quote,f60:1.954,f46:1.957,f44:1.967,f45:1.957};
vm.runInContext('applyLive(item,quote,false)',hu);
assert.equal(hEl('#op-159655').style.color,'');
assert.equal(hEl('#hl-159655').style.color,'');
assert.equal(hEl('#pc-159655').textContent,'1.954');

// ===== December 4 close: real closing IOPV, completed A-share closes, QQQM stays on its own 12/03 print =====
const close1204 = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/close-2026-12-04.json'),'utf8'));
const c4 = `new Date("2026-12-04T07:09:10Z")`;
assert.deepEqual(close1204.fixedTargets,['513390','159655','159501','QQQM']);
assert.deepEqual(close1204.fixedTargets.filter(code=>code==='QQQ'||code==='159941'),[]);
storage.clear();
// Keep the NAV selector on the fixture's clock, not the day the test is run.
const close1204Now = Date.parse('2026-12-04T07:09:10Z');
const close1204PrevDate = context.Date;
context.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [close1204Now])); }
  static now() { return close1204Now; }
};
for (const q of close1204.quotes) {
  const us = q.code === 'QQQM';
  const item = `{code:"${q.code}",isUsStock:${us}}`;
  const raw = {f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,f48:q.volume*q.price,quoteTime:q.quoteTime};
  const cand = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent",${c4}))`));
  assert.equal(cand.f43,q.price);
  assert.equal(cand.stale,false);
  assert.equal(cand.noTrades,false);
  assert.equal(cand.sessionState,'closed');
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[],${c4}))`));
  assert.equal(rows.length,us?close1204.expectedHistory.usRows:close1204.expectedHistory.ashareRows);
  assert.deepEqual(rows.at(-1).slice(0,2),[us?close1204.expectedHistory.usLastDate:close1204.expectedHistory.ashareLastDate,
    us?close1204.expectedHistory.usLastClose:q.price]);
  assert.equal(rows.at(-1)[2],null);
  if (us) {
    // QQQM is comparison-only: own regular print, no IOPV, no extended-hours price.
    assert.equal(run(`readIopvArchive(${item},${c4}).length`),0);
    assert.equal(run(`getArchivedCloseIopv(${item},"2026-12-04",${c4})`),null);
    assert.match(run(`quoteNote(${item},${JSON.stringify(cand)})`),/最近常规收盘.*非实时成交/);
    continue;
  }
  const archived = JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-12-04",${c4}))`));
  assert.deepEqual(archived,[q.quoteTime,q.price,q.iopv]);
  assert.equal(((q.price/q.iopv-1)*100).toFixed(2),q.premium);
  // Closing IOPV is its own series; never confused with the dated published NAV reference.
  const selected = JSON.parse(run(`JSON.stringify(selectNavForTest({...${item},quote:${JSON.stringify(cand)}},{"${q.code}":${JSON.stringify({...raw,iopv:q.iopv})}}))`));
  assert.equal(selected.nav,q.iopv);
  assert.equal(selected.navIsCloseIopv,true);
  assert.equal(selected.navIsLatest,false);
  const refs = JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[],${c4}),getStaticPublishedNavRows("${q.code}")))`));
  const referenceNav = navForDate(q.code,'2026-12-04');
  const datedReference = datedNavCache[q.code].filter(row=>row[0]<='2026-12-04').at(-1);
  // Current chart is retrospective: 12/04 NAV was subsequently disclosed and now belongs to T=12/04.
  assert.equal(datedReference[0],'2026-12-04');
  assert.equal(referenceNav,{'513390':2.0161,'159655':1.7731,'159501':1.6874}[q.code]);
  // Published NAV and closing IOPV can coincide numerically; provenance is distinct.
  assert.equal(archived[0].slice(0,10),'2026-12-04');
  assert.equal(refs.at(-1)[0],'2026-12-04');
  assert(Math.abs(refs.at(-1)[2]-(q.price/referenceNav-1)*100)<1e-9);
}
context.Date = close1204PrevDate;
storage.clear();
console.log(`PASS: December 4 close verified for ${close1204.quotes.map(q=>q.code).join(', ')} — A-share closes ${close1204.expectedHistory.ashareRows} rows, QQQM own print ${close1204.expectedHistory.usLastClose} on ${close1204.expectedHistory.usLastDate}`);

// December 7 cold-start audit: no browser cache is needed for QQQM's actual 12/04 close.
const morning1207 = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/morning-2026-12-07.json'),'utf8'));
const morning1207Now = Date.parse(morning1207.checkedAt);
const morning1207PrevDate = context.Date;
context.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [morning1207Now])); }
  static now() { return morning1207Now; }
};
storage.clear();
assert.deepEqual(morning1207.fixedTargets,['513390','159655','159501','QQQM']);
for (const q of morning1207.quotes) {
  const usItem = q.code==='QQQM';
  const item = `{code:"${q.code}",isUsStock:${usItem}}`;
  const raw = {f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,status:q.status||'',quoteTime:q.quoteTime,iopv:q.iopv??null};
  const cand = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent"))`));
  assert.equal(cand.f43,q.price);
  assert.equal(cand.suspended,q.status==='S');
  assert.equal(cand.noTrades,q.status==='S');
  assert.equal(cand.stale,q.status==='S');
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[]))`));
  assert.equal(rows.length,usItem?morning1207.expectedHistory.usRows:morning1207.expectedHistory.ashareRows);
  assert.equal(rows.at(-1)[0],'2026-12-04');
  assert(rows.every(row=>row[0]<'2026-12-07'));
  if (usItem) {
    assert.equal(rows.at(-1)[1],269.52);
    assert(rows.every(row=>row[2]===null));
    assert.equal(run(`readIopvArchive(${item}).length`),0);
    assert.match(run(`quoteNote(${item},${JSON.stringify(cand)})`),/最近常规收盘.*非实时成交/);
    storage.set('etf-closes-v1-QQQM','[["2026-12-04",999,99]]');
    assert.equal(run(`combineHistory(${item},[]).at(-1)[1]`),269.52);
    storage.clear();
    continue;
  }
  const selected = JSON.parse(run(`JSON.stringify(selectNavForTest({...${item},quote:${JSON.stringify(cand)}},{"${q.code}":${JSON.stringify(raw)}}))`));
  assert.equal(selected.nav,q.iopv);
  assert.equal(selected.navIsLatest,q.status!=='S');
  assert.equal(selected.navIsHaltIopv,q.status==='S');
  assert.equal(selected.navIsCloseIopv,false);
  assert.equal(((selected.quote.f43/selected.nav-1)*100).toFixed(2),q.premium);
  const missingIopv = {...raw,iopv:null};
  const fallback = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${q.code}":${JSON.stringify(missingIopv)}}))`));
  assert.equal(fallback.nav,navCache[q.code].nav);
  assert.equal(fallback.navFallbackDate,navCache[q.code].date);
  assert.equal(fallback.navIsLatest,false);
  assert.equal(fallback.navIsCloseIopv,false);
}
context.Date = morning1207PrevDate;
storage.clear();
console.log(`PASS: December 7 audit — fixed targets, QQQM real cold-start history, live/halted/dated NAV separation; ${assertionCount} assertions total`);

// ===== December 7 close: completed A-share closes, real closing IOPV, QQQM still on its own 12/04 print =====
// 12/07 A-share session closed at 15:00 CST; the US session had not opened, so QQQM has no 12/07 print.
const close1207 = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/close-2026-12-07.json'),'utf8'));
const close1207Now = Date.parse(close1207.auditTime);
const close1207PrevDate = context.Date;
context.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [close1207Now])); }
  static now() { return close1207Now; }
};
storage.clear();
assert.deepEqual(close1207.fixedTargets,['513390','159655','159501','QQQM']);
// QQQ / 159941 must never reappear as proxy targets.
assert.deepEqual(close1207.fixedTargets.filter(code=>code==='QQQ'||code==='159941'),[]);
for (const q of close1207.quotes) {
  const us = q.code === 'QQQM';
  const item = `{code:"${q.code}",isUsStock:${us}}`;
  const raw = {f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,quoteTime:q.quoteTime};
  const cand = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent"))`));
  assert.equal(cand.f43,q.price);
  assert.equal(cand.stale,false);
  assert.equal(cand.noTrades,false);
  assert.equal(cand.sessionState,'closed');
  assert.equal(((cand.f43/q.previousClose-1)*100).toFixed(2),
    ({'513390':'-1.57','159655':'-0.68','159501':'-1.14','QQQM':'-2.64'})[q.code]);
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[]))`));
  assert.equal(rows.length,us?close1207.expectedHistory.usRows:close1207.expectedHistory.ashareRows);
  assert.deepEqual(rows.at(-1),[us?close1207.expectedHistory.usLastDate:close1207.expectedHistory.ashareLastDate,
    us?close1207.expectedHistory.usLastClose:q.price,null]);
  // The previous verified close is preserved, not overwritten by today's print.
  assert.deepEqual(rows.at(-2),us?['2026-12-03',276.83,null]:
    ['2026-12-04',{'513390':2.355,'159655':1.923,'159501':2.019}[q.code],null]);
  if (us) {
    // QQQM is comparison-only: its own regular print, never A-share IOPV premium logic.
    assert.equal(run(`readIopvArchive(${item}).length`),0);
    assert.equal(run(`getArchivedCloseIopv(${item},"2026-12-07")`),null);
    assert.match(run(`quoteNote(${item},${JSON.stringify(cand)})`),/最近常规收盘.*非实时成交/);
    continue;
  }
  const archived = JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-12-07"))`));
  assert.deepEqual(archived,[q.quoteTime,q.price,q.iopv]);
  // A sampled IOPV must differ from the latest published NAV: the two must never be merged.
  assert.notEqual(archived[2],close1207.publishedNav[q.code].nav);
  assert.equal(((q.price/q.iopv-1)*100).toFixed(2),q.premium);
  const selected = JSON.parse(run(`JSON.stringify(selectNavForTest({...${item},quote:${JSON.stringify(cand)}},{"${q.code}":${JSON.stringify(raw)}}))`));
  assert.equal(selected.nav,q.iopv);
  assert.equal(selected.navIsCloseIopv,true);
  assert.equal(selected.navIsLatest,false);
  assert.equal(selected.navIsHaltIopv,false);
  const refs = JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[]),getStaticPublishedNavRows("${q.code}")))`));
  // Current retrospective reference uses the as-of dated NAV, never the sampled IOPV or latest cache.
  const datedReference = datedNavCache[q.code].filter(row=>row[0]<='2026-12-07').at(-1);
  assert.equal(datedReference[0],'2026-12-07');
  assert.equal(datedReference[1],navForDate(q.code,'2026-12-07'));
  assert.equal(refs.at(-1)[0],'2026-12-07');
  assert(Math.abs(refs.at(-1)[2]-(q.price/datedReference[1]-1)*100)<1e-9);
  // Even if the feed omits the IOPV field, the archived same-day close sample is the premium basis
  // and is labelled with its sampling time, never with a NAV valuation date.
  const fallback = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${q.code}":${JSON.stringify({...raw,iopv:null})}}))`));
  assert.equal(fallback.nav,q.iopv);
  assert.equal(fallback.navIsCloseIopv,true);
  assert.equal(fallback.navIsLatest,false);
  assert.equal(fallback.navFallbackDate,q.quoteTime);
  assert.notEqual(fallback.navFallbackDate,close1207.publishedNav[q.code].date);
}
// No valid trade must not be presented as an OHLC print: this morning both 513390 and 159501 opened halted (open 0).
for (const code of ['513390','159501']) {
  const halted = JSON.parse(run(`JSON.stringify(createQuoteCandidate({code:"${code}",isUsStock:false},{f43:${code==='513390'?2.355:2.019},f60:${code==='513390'?2.355:2.019},f46:0,f44:0,f45:0,f47:0,status:"S",quoteTime:"2026-12-07 10:07:32"},"tencent"))`));
  assert.equal(halted.noTrades,true);
  assert.equal(halted.stale,true);
  assert.equal(run(`fmtMetric(${halted.f46},3)`),'--');
  assert.equal(run(`fmtMetric(${halted.f44},3)`),'--');
  assert.equal(run(`fmtMetric(${halted.f45},3)`),'--');
}
context.Date = close1207PrevDate;
storage.clear();
console.log(`PASS: December 7 close verified for ${close1207.quotes.map(q=>q.code).join(', ')} — A-share closes ${close1207.expectedHistory.ashareRows} rows through ${close1207.expectedHistory.ashareLastDate}, QQQM own print ${close1207.expectedHistory.usLastClose} on ${close1207.expectedHistory.usLastDate}`);

// December 8 actual morning observations: today's IOPV is separate from published 12/04 NAV and 12/07 closing IOPV.
const morning1208 = JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/morning-2026-12-08.json'),'utf8'));
const morning1208Now = Date.parse(morning1208.checkedAt);
const morning1208PrevDate = context.Date;
context.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [morning1208Now])); }
  static now() { return morning1208Now; }
};
assert.deepEqual(morning1208.fixedTargets,['513390','159655','159501','QQQM']);
for (const q of morning1208.quotes) {
  storage.clear();
  const us = q.code==='QQQM';
  const item = `{code:"${q.code}",isUsStock:${us}}`;
  const raw = {f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,status:q.status||'',quoteTime:q.quoteTime,iopv:q.iopv??null};
  const candidate = JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent"))`));
  assert.equal(candidate.stale,q.status==='S');
  assert.equal(candidate.suspended,q.status==='S');
  assert.equal(candidate.noTrades,q.status==='S');
  const rows = JSON.parse(run(`JSON.stringify(combineHistory(${item},[]))`));
  assert.equal(rows.length,us?234:224);
  assert.equal(rows.at(-1)[0],'2026-12-07');
  assert(rows.every(row=>row[0]<'2026-12-08'));
  if (us) {
    assert.equal(rows.at(-1)[1],265.27);
    assert.equal(rows.at(-2)[1],269.52);
    assert(rows.every(row=>row[2]===null));
    assert.equal(run(`readIopvArchive(${item}).length`),0);
    storage.set('etf-closes-v1-QQQM','[["2026-12-07",999,99]]');
    assert.equal(run(`combineHistory(${item},[["2026-12-07",888,88]]).at(-1)[1]`),265.27);
    assert.equal(run(`getArchivedCloseIopv(${item},"2026-12-07")`),null);
    continue;
  }
  const selected = JSON.parse(run(`JSON.stringify(selectNavForTest({...${item},quote:${JSON.stringify(candidate)}},{"${q.code}":${JSON.stringify(raw)}}))`));
  assert.equal(selected.nav,q.iopv);
  assert.equal(selected.navIsLatest,q.status!=='S');
  assert.equal(selected.navIsHaltIopv,q.status==='S');
  assert.equal(selected.navIsCloseIopv,false);
  assert.equal(((q.price/selected.nav-1)*100).toFixed(2),q.premium);
  const fallback = JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${q.code}":${JSON.stringify({...raw,iopv:null})}}))`));
  assert.equal(fallback.nav,navCache[q.code].nav);
  assert.equal(fallback.navFallbackDate,navCache[q.code].date);
  assert.equal(fallback.navIsLatest,false);
  assert.equal(fallback.navIsCloseIopv,false);
  const previousIopv=JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-12-07"))`));
  assert.notEqual(previousIopv[2],q.iopv);
  const referenceRows=JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[]),getStaticPublishedNavRows("${q.code}")))`));
  const chartDatedNav = navForDate(q.code, rows.at(-1)[0]);
  assert(Math.abs(referenceRows.at(-1)[2]-(rows.at(-1)[1]/chartDatedNav-1)*100)<1e-9);
  if (q.status==='S') for (const field of ['f46','f44','f45']) assert.equal(run(`fmtMetric(${candidate[field]},3)`),'--');
}
context.Date = morning1208PrevDate;
storage.clear();
console.log(`PASS: December 8 morning — real QQQM close 265.27, 12/04 published NAV, live/halting/closing IOPV separation; ${assertionCount} assertions total`);

// ===== December 8 close: raw source parsing, cold-cache closes, separate IOPV/NAV provenance =====
const close1208=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/close-2026-12-08.json'),'utf8'));
const close1208Now=Date.parse(close1208.auditTime);
const close1208PrevDate=context.Date;
context.Date=class extends RealDate {
  constructor(...args) { super(...(args.length?args:[close1208Now])); }
  static now() { return close1208Now; }
};
assert.deepEqual(close1208.fixedTargets,['513390','159655','159501','QQQM']);
assert.equal(close1208.qqqmHistoryAudit.symbol,'QQQM');
assert.equal(close1208.qqqmHistoryAudit.currency,'USD');
assert.equal(close1208.qqqmHistoryAudit.date,'2026-12-07');
assert(Math.abs(close1208.qqqmHistoryAudit.close-265.27)<0.005);
// Exercise production parser on the freshly acquired 15:12–15:13 responses, not morning mocks.
const parserCtx=vm.createContext({window:{},isUsEtf:context.isUsEtf,Date,Math,console,setTimeout,clearTimeout,document:{createElement:()=>({remove(){}})}});
parserCtx.document.head={appendChild:script=>{
  for(const q of close1208.quotes) parserCtx.window['v_'+(q.code==='QQQM'?'us':q.code==='513390'?'sh':'sz')+q.code]=
    q.code==='QQQM'?close1208.rawUsQQQM:close1208.rawAshares[q.code];
  script.onload();
}};
let parsedClose1208;
parserCtx.capture=data=>{parsedClose1208=data;};
vm.runInContext(html.slice(html.indexOf('function fetchTencentQuotes('),html.indexOf('function fetchAll(')),parserCtx);
vm.runInContext('fetchTencentQuotes([{code:"513390",market:"SH"},{code:"159655",market:"SZ"},{code:"159501",market:"SZ"},{code:"QQQM",market:"US",isUsStock:true}],capture)',parserCtx);
assert.deepEqual(Object.keys(parsedClose1208).sort(),[...close1208.fixedTargets].sort());
for(const q of close1208.quotes) {
  storage.clear();
  const us=q.code==='QQQM';
  const item=`{code:"${q.code}",isUsStock:${us}}`;
  const raw=parsedClose1208[q.code];
  for(const [field,value] of [['f43',q.price],['f60',q.previousClose],['f46',q.open],['f44',q.high],['f45',q.low],['f47',q.volume]])
    assert.equal(raw[field],value);
  const cand=JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent"))`));
  assert.equal(cand.stale,false);
  assert.equal(cand.noTrades,false);
  assert.equal(cand.suspended,false);
  assert.equal(cand.sessionState,'closed');
  assert.equal(Number(((cand.f43/cand.f60-1)*100).toFixed(2)),q.changePercent);
  for(const field of ['f46','f44','f45']) assert.notEqual(run(`fmtMetric(${cand[field]},3)`),'--');
  const rows=JSON.parse(run(`JSON.stringify(combineHistory(${item},[]))`));
  assert.equal(rows.length,us?close1208.expectedHistory.usRows:close1208.expectedHistory.ashareRows);
  assert.deepEqual(rows.at(-1),[us?'2026-12-07':'2026-12-08',q.price,null]);
  assert.deepEqual(rows.at(-2),us?['2026-12-04',269.52,null]:['2026-12-07',q.previousClose,null]);
  assert.equal(new Set(rows.map(r=>r[0])).size,rows.length);
  assert(rows.every(r=>r[1]>0));
  storage.set('etf-closes-v1-'+q.code,JSON.stringify([[rows.at(-1)[0],999,99]]));
  assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${item},[["${rows.at(-1)[0]}",888,88]]).at(-1))`)),rows.at(-1));
  assert.equal(run(`cls(${q.changePercent})`),us?'down':'up');
  if(us) {
    assert.equal(raw.iopv,null);
    assert(rows.every(r=>r[2]===null));
    assert.equal(run(`readIopvArchive(${item}).length`),0);
    assert.equal(run(`getArchivedCloseIopv(${item},"2026-12-07")`),null);
    assert.equal(rows.filter(r=>r[0]==='2026-12-08').length,0);
    continue;
  }
  assert.equal(raw.iopv,q.iopv);
  assert.equal(cand.quoteTime,q.quoteTime);
  const archived=JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-12-08"))`));
  assert.deepEqual(archived,[q.quoteTime,q.price,q.iopv]);
  assert(Date.parse(q.quoteTime.replace(' ','T')+'+08:00')<=close1208Now);
  assert(close1208Now-Date.parse(q.quoteTime.replace(' ','T')+'+08:00')<180000);
  assert.equal(((q.price/q.iopv-1)*100).toFixed(2),q.premium);
  const selected=JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${q.code}":${JSON.stringify(raw)}}))`));
  assert.equal(selected.nav,q.iopv);
  assert.equal(selected.navIsCloseIopv,true);
  assert.equal(selected.navIsLatest,false);
  assert.equal(selected.navIsHaltIopv,false);
  assert.equal(selected.navFallbackDate,q.quoteTime);
  const fallback=JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${q.code}":${JSON.stringify({...raw,iopv:null})}}))`));
  assert.equal(fallback.nav,q.iopv);
  assert.equal(fallback.navIsCloseIopv,true);
  assert.equal(fallback.navIsLatest,false);
  assert.equal(fallback.navFallbackDate,q.quoteTime);
  const dated=close1208.publishedNav[q.code];
  assert.equal(dated.date,'2026-12-04');
  assert.equal(dated.nav,datedNavCache[q.code].find(row=>row[0]===dated.date)[1]);
  assert.notEqual(q.iopv,dated.nav);
  const refs=JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[]),getStaticPublishedNavRows("${q.code}")))`));
  // Retrospective references may be revised by newly disclosed NAV, not by live IOPV.
  // A frozen 12/08 curve must use the NAV disclosed for 12/08, never a later 12/09 value.
  assert(Math.abs(refs.at(-1)[2]-(q.price/navForDate(q.code,refs.at(-1)[0])-1)*100)<1e-9);
  // Equal numbers are possible across independent sources; verify provenance, not inequality.
  assert.notEqual(archived[0],navCache[q.code].date);
  // Later poisoned browser IOPV cannot overwrite an independently collected patrol close.
  storage.set('etf-iopv-v1-'+q.code,JSON.stringify([['2026-12-08 15:14:00',999,9,{source:'tencent-iopv-v2',navTime:'2026-12-08 15:14:00',collectedAt:'2026-12-08T07:14:01Z'}]]));
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-12-08",new Date("2026-12-08T07:15:00Z")))`)),archived);
}
context.Date=close1208PrevDate;
storage.clear();
console.log(`PASS: December 8 close — ${assertionCount} assertions; fixed targets; 225 A-share closes through 12/08, 234 real QQQM closes through 12/07; fresh raw IOPV, dated NAV, cache protection, OHLC and colors`);

// ===== December 9 morning: cold-cache completeness and current published NAV =====
const morning1209=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/morning-2026-12-09.json'),'utf8'));
const morning1209Stamp=Date.parse(morning1209.checkedAt), morning1209PrevDate=context.Date;
class Morning1209Date extends Date {constructor(...a){super(...(a.length?a:[morning1209Stamp]));}static now(){return morning1209Stamp;}}
context.Date=Morning1209Date;
assert.deepEqual(morning1209.fixedTargets,['513390','159655','159501','QQQM']);
for(const q of morning1209.quotes) {
  storage.clear();
  const us=q.code==='QQQM',item=`{code:"${q.code}",isUsStock:${us}}`;
  const raw={f43:q.price,f60:q.previousClose,f46:q.open,f44:q.high,f45:q.low,f47:q.volume,quoteTime:q.quoteTime,status:q.status||'',iopv:q.iopv??null};
  const cand=JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent"))`));
  assert.equal(cand.stale,q.status==='S');
  assert.equal(cand.noTrades,q.status==='S');
  assert.equal(cand.suspended,q.status==='S');
  const rows=JSON.parse(run(`JSON.stringify(combineHistory(${item},[]))`));
  assert.equal(rows.length,us?morning1209.expectedHistory.usRows:morning1209.expectedHistory.ashareRows);
  assert.equal(rows.at(-1)[0],'2026-12-08');
  assert(rows.every(row=>row[0]<'2026-12-09'));
  assert.equal(new Set(rows.map(row=>row[0])).size,rows.length);
  const actualLast=rows.at(-1);
  storage.set('etf-closes-v1-'+q.code,'[["2026-12-08",999,99],["2026-12-09",888,88]]');
  assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${item},[["2026-12-08",999,99],["2026-12-09",888,88]]).at(-1))`)),actualLast);
  assert.equal(run(`getArchivedCloseIopv(${item},"2026-12-10")`),null);
  assert.equal(run(`recordCompletedClose(${item},${JSON.stringify(cand)})`),us);
  if(us) {
    assert.deepEqual(actualLast,['2026-12-08',267.53,null]);
    assert.deepEqual(rows.at(-2),['2026-12-07',265.27,null]);
    assert(rows.every(row=>row[2]===null));
    assert.equal(run(`readIopvArchive(${item}).length`),0);
    assert.equal(run('getLatestStaticNavSnapshot("QQQM")'),null);
    assert.equal(run('cls(0.85)'),'up');
    continue;
  }
  const selected=JSON.parse(run(`JSON.stringify(selectNavForTest({...${item},quote:${JSON.stringify(cand)}},{"${q.code}":${JSON.stringify(raw)}}))`));
  assert.equal(selected.nav,q.iopv);
  assert.equal(selected.navIsLatest,q.status!=='S');
  assert.equal(selected.navIsHaltIopv,q.status==='S');
  assert.equal(selected.navIsCloseIopv,false);
  assert.equal(((q.price/selected.nav-1)*100).toFixed(2),q.premium);
  const fallback=JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${q.code}":${JSON.stringify({...raw,iopv:null})}}))`));
  assert(datedNavCache[q.code].some(row=>row[0]===morning1209.publishedNav[q.code].date && row[1]===morning1209.publishedNav[q.code].nav));
  assert.equal(fallback.nav,navCache[q.code].nav);
  assert.equal(fallback.navFallbackDate,navCache[q.code].date);
  if(q.status==='S') for(const field of ['f46','f44','f45']) assert.equal(run(`fmtMetric(${cand[field]},3)`),'--');
}
context.Date=morning1209PrevDate;
storage.clear();
console.log(`PASS: December 9 morning — ${assertionCount} assertions; 235 real QQQM closes through 12/08; 12/07 dated NAV, halted IOPV/OHLC, intraday-close rejection and poisoned cache`);

// Same-date archive fallback must not create a new sampled price/IOPV pair.
storage.clear();
const pairNow='new Date("2026-12-10T07:14:00Z")';
const pairQuote='{f43:1.922,quoteTime:"2026-12-10 15:13:00",stale:false,noTrades:false,suspended:false,missingPrice:false}';
const oldPairItem='{code:"159655",nav:1.7651,navIsCloseIopv:true,navFallbackDate:"2026-12-10 15:12:00"}';
run(`recordIopv(${oldPairItem},${pairQuote},${pairNow})`);
assert.equal(storage.has('etf-iopv-v1-159655'),false);
storage.set('etf-iopv-v1-159655',JSON.stringify([['2026-12-10 15:13:00',1.922,1.7651,{source:'tencent-iopv-v2',navTime:'2026-12-10 15:12:00',collectedAt:'2026-12-10T07:14:00Z'}]]));
assert.equal(run(`getArchivedCloseIopv({code:"159655"},"2026-12-10",${pairNow})`),null);
storage.clear();
run(`recordIopv({code:"159655",nav:1.7651,navIsCloseIopv:true,navFallbackDate:"2026-12-10 15:13:00"},${pairQuote},${pairNow})`);
assert.equal(storage.has('etf-iopv-v1-159655'),true);
assert.deepEqual(JSON.parse(run(`JSON.stringify(getArchivedCloseIopv({code:"159655"},"2026-12-10",${pairNow}))`)).slice(0,3),['2026-12-10 15:13:00',1.922,1.7651]);
assert.match(html,/d\.suspended \? '实采IOPV（停牌参考）' : '实采IOPV（无成交参考）'/);
assert.match(html,/priceSeriesLabel = isUsEtf\(item\) \? 'QQQM自身收盘价'/);
storage.clear();
console.log(`PASS: ${assertionCount} assertions; archived IOPV cannot be relabelled as a new sample; mismatched legacy close pairs rejected; halt/no-trade labels distinguished; QQQM history label accurate`);

// ===== December 9 close: freshly captured post-close responses (15:10–15:11 CST) =====
const close1209=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/close-2026-12-09.json'),'utf8'));
const close1209Now=Date.parse(close1209.auditTime);
const close1209PrevDate=context.Date;
context.Date=class extends RealDate {
  constructor(...args) { super(...(args.length?args:[close1209Now])); }
  static now() { return close1209Now; }
};
assert.deepEqual(close1209.fixedTargets,['513390','159655','159501','QQQM']);
// Fixed targets only: QQQ / 159941 must never appear as a proxy.
assert.deepEqual(close1209.fixedTargets.filter(code=>code==='QQQ'||code==='159941'),[]);
assert.equal(close1209.qqqmHistoryAudit.symbol,'QQQM');
assert.equal(close1209.qqqmHistoryAudit.currency,'USD');
assert.equal(close1209.qqqmHistoryAudit.date,'2026-12-08');
assert(Math.abs(close1209.qqqmHistoryAudit.close-267.53)<0.005);
// Production parser must read the raw 12/09 payloads, not fixture-shaped mocks.
const parser1209Ctx=vm.createContext({window:{},isUsEtf:context.isUsEtf,Date,Math,console,setTimeout,clearTimeout,document:{createElement:()=>({remove(){}})}});
parser1209Ctx.document.head={appendChild:script=>{
  for(const q of close1209.quotes) parser1209Ctx.window['v_'+(q.code==='QQQM'?'us':q.code==='513390'?'sh':'sz')+q.code]=
    q.code==='QQQM'?close1209.rawUsQQQM:close1209.rawAshares[q.code];
  script.onload();
}};
let parsedClose1209;
parser1209Ctx.capture=data=>{parsedClose1209=data;};
vm.runInContext(html.slice(html.indexOf('function fetchTencentQuotes('),html.indexOf('function fetchAll(')),parser1209Ctx);
vm.runInContext('fetchTencentQuotes([{code:"513390",market:"SH"},{code:"159655",market:"SZ"},{code:"159501",market:"SZ"},{code:"QQQM",market:"US",isUsStock:true}],capture)',parser1209Ctx);
assert.deepEqual(Object.keys(parsedClose1209).sort(),[...close1209.fixedTargets].sort());
for(const q of close1209.quotes) {
  storage.clear();
  const us=q.code==='QQQM';
  const item=`{code:"${q.code}",isUsStock:${us}}`;
  const raw=parsedClose1209[q.code];
  for(const [field,value] of [['f43',q.price],['f60',q.previousClose],['f46',q.open],['f44',q.high],['f45',q.low],['f47',q.volume]])
    assert.equal(raw[field],value);
  const cand=JSON.parse(run(`JSON.stringify(createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent"))`));
  assert.equal(cand.stale,false);
  assert.equal(cand.noTrades,false);
  assert.equal(cand.suspended,false);
  assert.equal(cand.sessionState,'closed');
  assert.equal(Number(((cand.f43/cand.f60-1)*100).toFixed(2)),q.changePercent);
  // A real close always prints OHLC: no '--' placeholders on a traded session.
  for(const field of ['f46','f44','f45']) assert.notEqual(run(`fmtMetric(${cand[field]},3)`),'--');
  const rows=JSON.parse(run(`JSON.stringify(combineHistory(${item},[]))`));
  assert.equal(rows.length,us?close1209.expectedHistory.usRows:close1209.expectedHistory.ashareRows);
  assert.deepEqual(rows.at(-1),[us?'2026-12-08':'2026-12-09',q.price,null]);
  assert.deepEqual(rows.at(-2),us?['2026-12-07',265.27,null]:['2026-12-08',q.previousClose,null]);
  assert.equal(new Set(rows.map(r=>r[0])).size,rows.length);
  assert(rows.every(r=>r[1]>0));
  // Verified close wins over any polluted browser cache or live override.
  storage.set('etf-closes-v1-'+q.code,JSON.stringify([[rows.at(-1)[0],999,99]]));
  assert.deepEqual(JSON.parse(run(`JSON.stringify(combineHistory(${item},[["${rows.at(-1)[0]}",888,88]]).at(-1))`)),rows.at(-1));
  // 涨红跌绿：all three A-share ETFs fell, QQQM rose.
  assert.equal(run(`cls(${q.changePercent})`),us?'up':'down');
  // Direction arrows are bound to the same sign rule as colors.
  assert.match(html,/const arrow = n=> \{[\s\S]{0,120}n > 0 \? '▲ ' : '▼ '/);
  if(us) {
    assert.equal(raw.iopv,null);
    assert(rows.every(r=>r[2]===null));
    assert.equal(run(`readIopvArchive(${item}).length`),0);
    assert.equal(run(`getArchivedCloseIopv(${item},"2026-12-08")`),null);
    // QQQM is comparison-only: no 12/09 row, no A-share IOPV premium.
    assert.equal(rows.filter(r=>r[0]==='2026-12-09').length,0);
    assert.match(run(`quoteNote(${item},${JSON.stringify(cand)})`),/最近常规收盘.*非实时成交/);
    continue;
  }
  assert.equal(raw.iopv,q.iopv);
  assert.equal(cand.quoteTime,q.quoteTime);
  const archived=JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-12-09"))`));
  assert.deepEqual(archived,[q.quoteTime,q.price,q.iopv]);
  assert(Date.parse(q.quoteTime.replace(' ','T')+'+08:00')<=close1209Now);
  assert(close1209Now-Date.parse(q.quoteTime.replace(' ','T')+'+08:00')<180000);
  // Real sampled IOPV premium at the close, never a NAV-derived stand-in.
  assert.equal(((q.price/q.iopv-1)*100).toFixed(2),q.premium);
  const selected=JSON.parse(run(`JSON.stringify(selectNavForTest({...${item},quote:${JSON.stringify(cand)}},{"${q.code}":${JSON.stringify(raw)}}))`));
  assert.equal(selected.nav,q.iopv);
  assert.equal(selected.navIsCloseIopv,true);
  assert.equal(selected.navIsLatest,false);
  assert.equal(selected.navIsHaltIopv,false);
  assert.equal(selected.navFallbackDate,q.quoteTime);
  const fallback=JSON.parse(run(`JSON.stringify(selectNavForTest(${item},{"${q.code}":${JSON.stringify({...raw,iopv:null})}}))`));
  assert.equal(fallback.nav,q.iopv);
  assert.equal(fallback.navIsCloseIopv,true);
  assert.equal(fallback.navIsLatest,false);
  assert.equal(fallback.navFallbackDate,q.quoteTime);
  // 12/09 historical block keeps its as-of fixture reference; latest cache may have advanced after 12/10 disclosure.
  const dated=close1209.publishedNav[q.code];
  assert.equal(dated.date,'2026-12-07');
  assert.equal(dated.nav,datedNavCache[q.code].find(row=>row[0]===dated.date)[1]);
  assert.equal(navCache[q.code].date,datedNavCache[q.code].at(-1)[0]);
  assert.equal(navCache[q.code].nav,datedNavCache[q.code].at(-1)[1]);
  const refs=JSON.parse(run(`JSON.stringify(buildHistoricalReferenceRows(combineHistory(${item},[]),getStaticPublishedNavRows("${q.code}")))`));
  assert.equal(refs.at(-1)[0],'2026-12-09');
  // Historical reference carries the dated NAV available for the chart date: a labelled reference, not today's IOPV.
  const refDatedNav = navForDate(q.code, refs.at(-1)[0]);
  assert(Math.abs(refs.at(-1)[2]-(q.price/refDatedNav-1)*100)<1e-9);
  assert.equal(fallback.navFallbackDate,q.quoteTime);
  // Later poisoned browser IOPV cannot overwrite an independently collected patrol close.
  storage.set('etf-iopv-v1-'+q.code,JSON.stringify([['2026-12-09 15:20:00',999,9,{source:'tencent-iopv-v2',navTime:'2026-12-09 15:20:00',collectedAt:'2026-12-09T07:20:01Z'}]]));
  assert.deepEqual(JSON.parse(run(`JSON.stringify(getArchivedCloseIopv(${item},"2026-12-09",new Date("2026-12-09T07:21:00Z")))`)),archived);
}
context.Date=close1209PrevDate;
storage.clear();
console.log(`PASS: December 9 close — 226 verified A-share closes through 12/09, 235 real QQQM closes through 12/08 at ${close1209.expectedHistory.usLastClose}; fresh sampled IOPV premiums, 12/07 dated NAV carried as reference, cache protection, green-on-fall colors`);

// Extended-session quotes must match today's open window, never yesterday's after-hours.
run('var extProbe={code:"QQQM",isUsStock:true,extSnapshot:{price:265,time:"2026-12-11 18:00:00",tag:"after"}}; var extRegular={f43:263.72,stale:false,quoteTime:"2026-12-11 16:00:02"}');
assert.equal(run('getExtendedSnapshot(extProbe,extRegular,new Date("2026-12-11T23:01:00Z")).price'),265);
assert.equal(run('getExtendedSnapshot(extProbe,extRegular,new Date("2026-12-14T13:00:00Z"))'),null);
assert.equal(run('getExtendedSnapshot(extProbe,extRegular,new Date("2026-12-12T23:01:00Z"))'),null);
run('extProbe.extSnapshot={price:265,time:"2026-12-11 20:00:00",tag:"after"}');
assert.equal(run('getExtendedSnapshot(extProbe,extRegular,new Date("2026-12-12T01:01:00Z"))'),null);
run('extProbe.extSnapshot={price:265,time:"2026-12-14 08:00:00",tag:"before"}');
assert.equal(run('getExtendedSnapshot(extProbe,extRegular,new Date("2026-12-14T13:01:00Z")).price'),265);
assert.equal(run('getExtendedSnapshot(extProbe,extRegular,new Date("2026-12-14T15:00:00Z"))'),null);
const collectorSource=fs.readFileSync(path.join(root,'tools/collect-close.cjs'),'utf8');
assert(collectorSource.includes('status:a[40].trim()'));
console.log(`PASS: ${assertionCount} total assertions; QQQM extended-session dates/windows and collector halt-status offset guarded`);
