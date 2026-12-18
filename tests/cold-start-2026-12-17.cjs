'use strict';
// Cold-browser gate for 2026-12-17 10:16 CST: empty localStorage, real Tencent raw payloads.
// The three A-share QDII ETFs remain halted (status S, zero volume/OHLC); 12/16 stays the last verified close.
// QQQM's own 12/16 regular close (263.01) is added; after-hours prints never enter the history.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const fixture = require('./fixtures/morning-2026-12-17.json');
const clock = Date.parse(fixture.checkedAt);
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [clock])); }
  static now() { return clock; }
}
const storage = new Map();
const timers = new Map();
let timerId = 0;
const ctx = vm.createContext({
  console: { log() {}, warn() {}, error() {} }, Date: Clock, Intl, Map, Set,
  window: {}, document: { getElementById: () => null }, fmt: (n, d) => Number(n).toFixed(d),
  setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, ms }); return id; },
  clearTimeout: id => timers.delete(id),
  localStorage: {
    getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v),
    removeItem: k => storage.delete(k), key: i => Array.from(storage.keys())[i] ?? null,
    get length() { return storage.size; }
  }
});
const run = code => vm.runInContext(code, ctx);
const json = code => JSON.parse(run(`JSON.stringify(${code})`));
for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (/\bsrc=/.test(m[1])) continue;
  if (m[2].includes('const STATIC_HIST_DATA') || m[2].includes('const patch =')) run(m[2]);
}
for (const file of ['quote-integrity.js', 'history-integrity.js', 'extended-quotes.js']) {
  run(fs.readFileSync(path.join(root, file), 'utf8'));
}
ctx.getStaticHistory = item => json(`STATIC_HIST_DATA[${JSON.stringify(item.code)}] || []`);
run(html.slice(html.indexOf('const PORTFOLIO ='), html.indexOf('/* ============ 工具')));
run(html.slice(html.indexOf('const fmt ='), html.indexOf('function getFallbackNavLabel')));
const selectionStart = html.indexOf('      const tx = txData[p.code];');
const selectionEnd = html.indexOf('      updateNavDisplay(p);', selectionStart);
assert(selectionStart > 0 && selectionEnd > selectionStart);
run(`function selectNav(p,txData){${html.slice(selectionStart, selectionEnd)}return p;}`);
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

// 2. Empty cache must still render the full verified history: 231 A-share closes, 241 QQQM own closes.
for (const q of fixture.quotes) {
  const us = q.code === 'QQQM';
  const item = `{code:"${q.code}",isUsStock:${us}}`;
  const rows = json(`combineHistory(${item},[])`);
  assert.equal(rows.length, us ? fixture.expectedHistory.usRows : fixture.expectedHistory.ashareRows, `${q.code} cold-start rows`);
  const lastDate = us ? fixture.expectedHistory.usLastDate : fixture.expectedHistory.ashareLastDate;
  assert.equal(rows.at(-1)[0], lastDate);
  assert.equal(new Set(rows.map(r => r[0])).size, rows.length);
  assert(rows.every(r => r[1] > 0));
  if (us) {
    assert.deepEqual(rows.at(-1), [fixture.expectedHistory.usLastDate, fixture.expectedHistory.usLastClose, null]);
    assert(rows.every(r => r[2] === null));
    assert.equal(run('getExpectedUsCloseDate()'), fixture.expectedHistory.usLastDate);
    assert.equal(run('getMarketDate({code:"QQQM",isUsStock:true})'), fixture.expectedHistory.usMarketDate);
  } else {
    // Today's halt is not a close: the last verified print stays 12/16.
    assert.deepEqual(rows.at(-1), ['2026-12-16', q.price, null]);
    assert.equal(run(`combineHistory({code:"${q.code}"},[]).some(r=>r[0]==="2026-12-17")`), false);
  }
}

// 3. Keep the captured 12/15 disclosure immutable; later patrols may extend the retrospective tail.
const mirror = vm.runInNewContext('(' + html.match(/const PUBLISHED_NAV_CACHE = (\{[\s\S]*?\});/)[1] + ')');
for (const [code, nav] of Object.entries(fixture.publishedNav)) {
  assert.deepEqual(json(`getStaticPublishedNavRows('${code}').find(row=>row[0]==='${nav.date}')`), [nav.date, nav.nav]);
  const latest = json(`getLatestStaticNavSnapshot('${code}')`);
  assert(latest.date >= nav.date && latest.nav > 0);
  assert.deepEqual(json(`PUBLISHED_NAV_CACHE['${code}']`), latest);
  assert.equal(mirror[code].date, latest.date);
  assert.equal(mirror[code].nav, latest.nav);
  assert.deepEqual(json(`getStaticPublishedNavRows('${code}').at(-1)`), [latest.date, latest.nav]);
}
assert.equal(run('getLatestStaticNavSnapshot("QQQM")'), null);

// 4. Real raw payloads: halted status, zero OHLC, halting IOPV reference, and no IOPV archiving.
ctx.document.createElement = () => ({ remove() {} });
ctx.document.head = {
  appendChild: script => {
    for (const q of fixture.quotes) {
      ctx.window['v_' + (q.code === 'QQQM' ? 'us' : q.code === '513390' ? 'sh' : 'sz') + q.code] =
        q.code === 'QQQM' ? fixture.rawUsQQQM : fixture.rawAshares[q.code];
    }
    script.onload();
  }
};
let parsed;
ctx.capture = data => { parsed = data; };
run('fetchTencentQuotes(PORTFOLIO,capture)');
assert.deepEqual(Object.keys(parsed).sort(), [...fixture.fixedTargets].sort());
for (const q of fixture.quotes) {
  const us = q.code === 'QQQM';
  const item = `{code:"${q.code}",isUsStock:${us}}`;
  const raw = parsed[q.code];
  assert.equal(raw.f43, q.price);
  assert.equal(raw.f60, q.previousClose);
  assert.equal(raw.quoteTime, us ? q.quoteTime : q.quoteTime.replace(/[-: ]/g, ''));
  assert.equal(run(`getQuoteStamp(${item},${JSON.stringify(raw)})`), q.quoteTime);
  const cand = json(`createQuoteCandidate(${item},${JSON.stringify(raw)},"tencent")`);
  if (us) {
    assert.equal(raw.iopv, null);
    assert.equal(cand.sessionState, 'closed');
    assert.equal(cand.stale, false);
    assert.equal(cand.noTrades, false);
    assert.equal(cand.suspended, false);
    assert.equal(Number(cand.f170.toFixed(2)), q.changePercent);
    for (const field of ['f46', 'f44', 'f45']) assert.notEqual(run(`fmtMetric(${cand[field]},3)`), '--');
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
  for (const field of ['f46', 'f44', 'f45']) assert.equal(run(`fmtMetric(${cand[field]},3)`), '--');
  assert.equal(run('cls(0)'), 'flat');
  assert.equal(run(`cls(${cand.f170})`), 'flat');
  const selected = json(`selectNav(${item},{"${q.code}":${JSON.stringify(raw)}})`);
  assert.equal(selected.navIsHaltIopv, true);
  assert.equal(selected.navIsLatest, false);
  assert.equal(selected.navIsCloseIopv, false);
  assert.equal(selected.nav, q.iopv);
  assert.equal(selected.navFallbackDate, q.quoteTime);
  assert.match(run(`quoteNote(${item},{suspended:true,quoteTime:"${q.quoteTime}"})`), /停牌/);
  assert.equal(((q.price / q.iopv - 1) * 100).toFixed(2), q.premium);
  // A halted, zero-volume sample can never become a closing IOPV or replace the dated NAV.
  const before = run(`readIopvArchive(${item}).length`);
  run(`recordIopv(${item},{f43:${q.price},f47:0,quoteTime:"${q.quoteTime}",stale:${cand.stale},suspended:${cand.suspended},noTrades:${cand.noTrades},missingPrice:${cand.missingPrice}},new Date("${fixture.checkedAt}"))`);
  assert.equal(run(`readIopvArchive(${item}).length`), before);
  assert.equal(run(`getArchivedCloseIopv(${item},"2026-12-17")`), null);
  // The captured 12/15 NAV remains separate from halt IOPV; newer disclosed tails are allowed.
  assert.notEqual(q.iopv, fixture.publishedNav[q.code].nav);
  const dated = json(`getLatestStaticNavSnapshot('${q.code}')`);
  assert(dated.date >= fixture.publishedNav[q.code].date);
  assert.deepEqual(json(`getStaticPublishedNavRows('${q.code}').find(row=>row[0]==='${fixture.publishedNav[q.code].date}')`),
    [fixture.publishedNav[q.code].date, fixture.publishedNav[q.code].nav]);
}
assert.equal(storage.size, 0);
assert.equal(timers.size, 0);

// 5. The QQQM raw print is its own regular-session close, never QQQ or an extended-hours price.
const usRaw = fixture.rawUsQQQM.split('~');
assert.equal(usRaw[2], 'QQQM.OQ');
assert.equal(usRaw[30].slice(0, 10), fixture.qqqmHistory.date);
assert.equal(Number(usRaw[3]), fixture.qqqmHistory.close);
assert(Number(usRaw[6]) > 0);
const usRows = json('combineHistory({code:"QQQM",isUsStock:true},[])');
assert.equal(usRows.length, fixture.qqqmHistory.rows);
assert.deepEqual(usRows.at(-1), [fixture.qqqmHistory.date, fixture.qqqmHistory.close, null]);
assert(usRows.every(r => r[2] === null));
console.log('PASS: December 17 cold cache — three 12/15 disclosed NAVs independently captured, 241 real QQQM own closes through 12/16 at 263.01; all three A-share ETFs halted with -- OHLC and neutral color; sampled IOPV stays a halt reference and is never archived or NAV-backfilled; no A-share IOPV applied to QQQM');
