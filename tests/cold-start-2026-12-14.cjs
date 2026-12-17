'use strict';
// Cold-browser gate for 2026-12-14 10:14 CST: empty localStorage, real Tencent raw payloads.
// The three A-share QDII ETFs are halted (status S, zero volume/OHLC); 12/11 stays the last verified close.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/morning-2026-12-14.json'), 'utf8'));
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
const run = code => vm.runInContext(code, ctx);
const json = code => JSON.parse(run(`JSON.stringify(${code})`));
for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if(/\bsrc=/.test(match[1])) continue;
  new vm.Script(match[2]);
  if(match[2].includes('const STATIC_HIST_DATA') || match[2].includes('const patch =')) run(match[2]);
}
for(const file of ['quote-integrity.js','history-integrity.js','extended-quotes.js']) run(fs.readFileSync(path.join(root,file),'utf8'));
ctx.getStaticHistory = item => json(`STATIC_HIST_DATA[${JSON.stringify(item.code)}] || []`);
run(html.slice(html.indexOf('const PORTFOLIO ='), html.indexOf('/* ============ 工具')));
run(html.slice(html.indexOf('const fmt ='), html.indexOf('function getFallbackNavLabel')));
const selectionStart = html.indexOf('      const tx = txData[p.code];');
const selectionEnd = html.indexOf('      updateNavDisplay(p);', selectionStart);
assert(selectionStart > 0 && selectionEnd > selectionStart);
run(`function selectNav(p,txData){${html.slice(selectionStart,selectionEnd)}return p;}`);
run(html.slice(html.indexOf('function fetchTencentQuotes('), html.indexOf('function fetchAll(')));

// 1. Fixed identity and holdings are unchanged by a data refresh.
assert.deepEqual(json('ETF_TARGET_CODES'), fixture.fixedTargets);
assert.deepEqual(json('PORTFOLIO.map(p=>p.code)'), fixture.fixedTargets);
assert.equal(run('PORTFOLIO.filter(p=>!p.isCompare).reduce((s,p)=>s+p.totalAmt,0)'), 650099);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").totalVol'), 0);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").isCompare'), true);
assert.equal(run('PORTFOLIO.find(p=>p.code==="QQQM").isUsStock'), true);
assert.match(json('PORTFOLIO.find(p=>p.code==="159501").name'), /嘉实.*纳指100/);
assert.equal(storage.size, 0);

// 2. Empty cache must still render 228 A-share closes and 238 of QQQM's own closes.
for(const q of fixture.quotes) {
  const us = q.code === 'QQQM';
  const item = `{code:"${q.code}",isUsStock:${us}}`;
  const rows = json(`combineHistory(${item},[])`);
  assert.equal(rows.length, us ? fixture.expectedHistory.usRows : fixture.expectedHistory.ashareRows, `${q.code} cold-start rows`);
  assert.equal(rows.at(-1)[0], us ? fixture.expectedHistory.usLastDate : fixture.expectedHistory.ashareLastDate);
  assert.equal(new Set(rows.map(r=>r[0])).size, rows.length);
  assert(rows.every(r=>r[1]>0));
  if(us) {
    assert.deepEqual(rows.at(-1), ['2026-12-11', fixture.expectedHistory.usLastClose, null]);
    assert(rows.every(r=>r[2]===null));
    assert.equal(run('getExpectedUsCloseDate()'), '2026-12-11');
    assert.equal(run('getMarketDate({code:"QQQM"})'), fixture.expectedHistory.usMarketDate);
    assert.equal(run('combineHistory({code:"QQQM"},[]).some(r=>r[0]==="2026-12-14")'), false);
  } else {
    // Today's halt is not a close: the last verified print is 12/11.
    assert.deepEqual(rows.at(-1), ['2026-12-11', q.price, null]);
    assert.equal(run('combineHistory({code:"' + q.code + '"},[]).some(r=>r[0]==="2026-12-14")'), false);
  }
}

// 3. Keep the NAV captured by this older fixture; later disclosed valuations may extend the retrospective cache.
const mirror = vm.runInNewContext('(' + html.match(/const PUBLISHED_NAV_CACHE = (\{[\s\S]*?\});/)[1] + ')');
for(const q of fixture.quotes.filter(x=>x.code !== 'QQQM')) {
  const navRows = json(`getStaticPublishedNavRows("${q.code}")`);
  const nav = fixture.publishedNav[q.code];
  assert(navRows.length >= 28, `${q.code} dated NAV rows`);
  assert.deepEqual(navRows.filter(r=>r[0]<=nav.date).at(-1), [nav.date, nav.nav]);
  // Rows visible at this frozen clock must be dated, positive valuations; later patrols may append newer dates.
  const marketDate = run(`getMarketDate({code:"${q.code}"})`);
  assert(navRows.filter(r=>r[0]<=marketDate).every(r=>/^\d{4}-\d{2}-\d{2}$/.test(r[0])&&r[1]>0));
  const latest = navRows.at(-1);
  const snapshot = json(`getLatestStaticNavSnapshot("${q.code}")`);
  assert.equal(snapshot.date, latest[0]);
  assert.equal(snapshot.nav, latest[1]);
  assert.equal(mirror[q.code].date, latest[0]);
  assert.equal(mirror[q.code].nav, latest[1]);
  // A historical price bar may use only a NAV valuation date at or before that bar.
  const refs = json(`buildHistoricalReferenceRows(combineHistory({code:"${q.code}"},[]),getStaticPublishedNavRows("${q.code}"))`);
  assert.equal(refs.at(-1)[0], '2026-12-11');
  const refNav = navRows.filter(r=>r[0]<=refs.at(-1)[0]).at(-1)[1];
  assert(Math.abs(refs.at(-1)[2] - (q.price / refNav - 1) * 100) < 1e-9);
  // The historical NAV reference and today's sampled IOPV are different instruments, not one number.
  assert.equal(run(`isIopvCurrent({code:"${q.code}"},${nav.nav},"${nav.date}")`), false);
  assert.equal(run(`isIopvCurrent({code:"${q.code}"},${q.iopv},"${q.quoteTime}")`), true);
  assert.equal(((q.price / q.iopv - 1) * 100).toFixed(2), q.premium);
}

// 4. Real raw payloads: halted status, zero OHLC, halting IOPV reference, and no IOPV archiving.
ctx.document.createElement = () => ({remove(){}});
ctx.document.head = {appendChild:script=>{
  for(const q of fixture.quotes) ctx.window['v_' + (q.code === 'QQQM' ? 'us' : q.code === '513390' ? 'sh' : 'sz') + q.code] =
    q.code === 'QQQM' ? fixture.rawUsQQQM : fixture.rawAshares[q.code];
  script.onload();
}};
let parsed;
ctx.capture = data => {parsed = data;};
run('fetchTencentQuotes(PORTFOLIO,capture)');
assert.deepEqual(Object.keys(parsed).sort(), [...fixture.fixedTargets].sort());
for(const q of fixture.quotes) {
  const us = q.code === 'QQQM';
  const item = `{code:"${q.code}",isUsStock:${us}}`, raw = parsed[q.code];
  assert.equal(raw.f43, q.price);
  assert.equal(raw.f60, q.previousClose);
  // A-share raw timestamps stay 14-digit; US rows arrive already formatted.
  assert.equal(raw.quoteTime, us ? q.quoteTime : q.quoteTime.replace(/[-: ]/g, ''));
  assert.equal(run(`getQuoteStamp(${item},${JSON.stringify(raw)})`), q.quoteTime);
  const cand = json(`createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent")`);
  if(us) {
    assert.equal(raw.iopv, null);
    assert.equal(cand.sessionState, 'closed');
    assert.equal(cand.stale, false);
    assert.equal(cand.noTrades, false);
    assert.equal(cand.suspended, false);
    assert.equal(Number(cand.f170.toFixed(2)), q.changePercent);
    assert.equal(run(`fmtMetric(${cand.f44},2)`), '265.76');
    assert.equal(run(`cls(${cand.f170})`), 'up');
    assert.equal(run('readIopvArchive({code:"QQQM"}).length'), 0);
    continue;
  }
  assert.equal(raw.status, 'S');
  assert.equal(raw.iopv, q.iopv);
  assert.equal(cand.suspended, true, `${q.code} halt is not a live quote`);
  assert.equal(cand.noTrades, true);
  assert.equal(cand.stale, true);
  assert.equal(cand.f170, 0);
  // No trade evidence means no fabricated OHLC and a neutral, not red, row.
  for(const field of ['f46','f44','f45']) assert.equal(run(`fmtMetric(${cand[field]},3)`), '--');
  assert.equal(run('cls(0)'), 'flat');
  assert.equal(run(`cls(${cand.f170})`), 'flat');
  const selected = json(`selectNav(${item},{"${q.code}":${JSON.stringify(raw)}})`);
  assert.equal(selected.navIsHaltIopv, true);
  assert.equal(selected.navIsLatest, false);
  assert.equal(selected.navIsCloseIopv, false);
  assert.equal(selected.nav, q.iopv);
  assert.equal(selected.navFallbackDate, q.quoteTime);
  assert.match(run(`quoteNote(${item},{suspended:true,quoteTime:"${q.quoteTime}"})`), /停牌/);
  // A halted, zero-volume sample can never become a closing IOPV.
  const before = run(`readIopvArchive(${item}).length`);
  run(`recordIopv(${item},{f43:${q.price},f47:0,quoteTime:"${q.quoteTime}",stale:${cand.stale},suspended:${cand.suspended},noTrades:${cand.noTrades},missingPrice:${cand.missingPrice}},new Date("${fixture.checkedAt}"))`);
  assert.equal(run(`readIopvArchive(${item}).length`), before);
  assert.equal(run(`getArchivedCloseIopv(${item},"2026-12-14")`), null);
  const archive = json(`readIopvArchive(${item})`);
  assert.equal(archive.length, 19, `${q.code} verified close IOPV samples`);
  assert.equal(archive.at(-1)[0].slice(0,10), '2026-12-11');
  // 12/10 has no captured raw sample, so it must stay absent rather than be filled from NAV.
  assert(!archive.some(r=>r[0].slice(0,10) === '2026-12-10'));
}
assert.equal(storage.size, 0);
assert.equal(timers.size, 0);

// 5. Every chart series the page can draw comes from the verified rows above, not a live-only patch.
assert.deepEqual(json('combineHistory({code:"513390"},[]).at(-3)'), ['2026-12-09',2.311,null]);
assert.deepEqual(json('combineHistory({code:"QQQM"},[]).at(-2)'), ['2026-12-10',260.51,null]);
console.log(`PASS: December 14 morning cold start — ${fixture.quotes.length} real raw payloads; 228 A-share closes with 12/11 last, 238 QQQM closes with 263.72 last; dated NAV fixture preserved with mirrored current tail for all three QDII ETFs; halted S rows stay neutral-coloured with -- OHLC; sampled IOPV stays a halt reference and is never archived or NAV-backfilled`);
