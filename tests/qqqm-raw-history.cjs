'use strict';
// Expected prices come only from Yahoo's recorded raw quote.close, never the repaired table/mapping.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const fixture = require('./fixtures/qqqm-raw-2027-01-01.json');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const result = fixture.rawResponse.chart.result[0];
assert.equal(fixture.rawResponse.chart.error, null);
assert.equal(result.meta.symbol, 'QQQM');
assert.equal(result.meta.currency, 'USD');
assert.equal(result.meta.exchangeTimezoneName, 'America/New_York');
assert.equal(result.meta.dataGranularity, '1d');
const url = new URL(fixture.url);
assert.equal(url.hostname, 'query1.finance.yahoo.com');
assert.equal(url.pathname, '/v8/finance/chart/QQQM');
assert.equal(url.searchParams.get('interval'), '1d');
assert.equal(fixture.fetchedAt, '2027-01-01T07:19:23.593Z');
const rawClose = result.indicators.quote[0].close;
assert.equal(result.timestamp.length, 251);
assert.equal(rawClose.length, 251);
const nyDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
});
const expected = result.timestamp.map((timestamp, index) => {
  assert(Number.isInteger(timestamp));
  assert(Number.isFinite(rawClose[index]) && rawClose[index] > 0);
  if (index) assert(timestamp > result.timestamp[index - 1]);
  return [nyDate.format(new Date(timestamp * 1000)), Number(rawClose[index].toFixed(2)), null];
});
assert.equal(new Set(expected.map(row => row[0])).size, 251);
assert.deepEqual(expected[0], ['2026-01-02', 252.44, null]);
assert.deepEqual(expected[178], ['2026-09-18', 296.91, null]);
assert.deepEqual(expected[179], ['2026-09-21', 305.27, null]);
assert.deepEqual(expected.at(-1), ['2026-12-31', 272.84, null]);
let clock = Date.parse('2027-01-01T15:21:00+08:00');
class Clock extends Date {
  constructor(...args) { super(...(args.length ? args : [clock])); }
  static now() { return clock; }
}
const storage = new Map();
const ctx = vm.createContext({
  Date: Clock, Intl, Map, Set, console, window: {},
  document: {
    getElementById: () => null,
    createElement: () => { throw new Error('QQQM must not request A-share NAV'); }
  },
  localStorage: {
    getItem: key => storage.get(key) || null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key)
  }
});
const run = code => vm.runInContext(code, ctx);
const json = code => JSON.parse(run('JSON.stringify(' + code + ')'));
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  if (!/\bsrc=/.test(match[1]) &&
      (match[2].includes('const STATIC_HIST_DATA') || match[2].includes('const patch ='))) run(match[2]);
}
for (const file of ['quote-integrity.js', 'history-integrity.js']) {
  run(fs.readFileSync(path.join(root, file), 'utf8'));
}
run(html.slice(html.indexOf('const PORTFOLIO ='), html.indexOf('/* ============ 工具')));
// Execute the actual page history accessor/rendering path, not a test-only copy.
run(html.slice(html.indexOf('function getStaticHistory('), html.indexOf('let charts =')));
ctx.renderChart = (item, rows) => { ctx.rendered = rows; };
const qqqm = 'PORTFOLIO.find(p => p.code === "QQQM")';
assert.deepEqual(json('ETF_TARGET_CODES'), ['513390', '159655', '159501', 'QQQM']);
assert.deepEqual(json('PORTFOLIO.map(p => p.code)'), ['513390', '159655', '159501', 'QQQM']);
assert.match(run('PORTFOLIO.find(p => p.code === "159501").name'), /嘉实.*纳指100/);
assert.equal(run('PORTFOLIO.filter(p => !p.isCompare).reduce((sum, p) => sum + p.totalAmt, 0)'), 650099);
assert.deepEqual(json(`({compare:${qqqm}.isCompare, us:${qqqm}.isUsStock,
  trades:${qqqm}.trades, amount:${qqqm}.totalAmt, volume:${qqqm}.totalVol, nav:${qqqm}.nav})`),
  { compare: true, us: true, trades: [], amount: 0, volume: 0, nav: null });
const combined = json(`combineHistory(${qqqm}, [])`);
assert.equal(combined.length, 251);
expected.forEach((row, index) => assert.deepEqual(combined[index], row, `raw QQQM point ${index}: ${row[0]}`));
assert(combined.every(row => row.length === 3 && row[2] === null));
const expectedByDate = new Map(expected.map(row => [row[0], row]));
for (const row of json(`getStaticHistory(${qqqm})`)) assert.deepEqual(row, expectedByDate.get(row[0]));
// Real pre-repair adjusted boundary prices in a legacy browser cache cannot overwrite raw closes.
const legacyCache = expected.map(row => row.slice());
legacyCache[0][1] = 251.538;
legacyCache[178][1] = 296.597;
storage.set('etf-closes-v1-QQQM', JSON.stringify(legacyCache));
ctx.legacyCache = legacyCache;
assert.deepEqual(json(`combineHistory(${qqqm}, legacyCache)`), expected);
// Even an A-share NAV/IOPV-shaped poisoned cache must never give QQQM a premium column.
storage.set('etf-iopv-v1-QQQM', JSON.stringify([['2026-12-31 15:10:00', 272.84, 2.0634]]));
assert.deepEqual(json(`readIopvArchive(${qqqm})`), []);
assert.deepEqual(json(`getStaticPublishedNavRows("QQQM")`), []);
assert.equal(run('getLatestStaticNavSnapshot("QQQM")'), null);
ctx.expected = expected;
assert.deepEqual(json(`buildHistoricalReferenceRows(expected, getStaticPublishedNavRows("513390"), ${qqqm})`), expected);
const beforeIopv = storage.get('etf-iopv-v1-QQQM');
run('recordIopv({code:"QQQM",nav:2.0634,navIsLatest:true,navFallbackDate:"2027-01-01 15:10:00"},' +
  '{f43:272.84,quoteTime:"2027-01-01 15:10:00"})');
assert.equal(storage.get('etf-iopv-v1-QQQM'), beforeIopv);
for (const date of ['2027-01-01T15:21:00+08:00', '2027-01-01T17:30:00-05:00']) {
  ctx.holiday = new Date(date);
  for (const code of ['513390', '159655', '159501', 'QQQM']) {
    const item = `PORTFOLIO.find(p => p.code === "${code}")`;
    const rows = json(`combineHistory(${item}, [["2027-01-01",272.84,99]], holiday)`);
    assert.equal(rows.at(-1)[0], '2026-12-31');
    assert(!rows.some(row => row[0] >= '2027-01-01'));
    assert.equal(run(`recordCompletedClose(${item}, {f43:272.84,quoteTime:"2027-01-01 16:00:01"}, holiday)`), false);
  }
}
assert.equal(run('isChinaTradingDate("2027-01-01")'), false);
assert.equal(run('isUsTradingDate("2027-01-01")'), false);
for (const file of ['quote-integrity.js', 'history-integrity.js', 'extended-quotes.js']) {
  assert(html.includes(`<script src="${file}?v=20270101-close1"></script>`));
}
// Replay the actual applyLive DOM path with the unchanged, previously recorded Tencent response.
const morning = require('./fixtures/morning-2027-01-01.json');
const quote = morning.quotes.find(row => row.code === 'QQQM');
const raw = {
  f43: quote.price, f60: quote.previousClose, f46: quote.open, f44: quote.high,
  f45: quote.low, f47: quote.volume, quoteTime: quote.quoteTime
};
const tencentFields = morning.rawUsQQQM.split('~');
assert.equal(raw.f43, Number(tencentFields[3]));
assert.equal(raw.f46, Number(tencentFields[5]));
assert.equal(raw.f44, Number(tencentFields[33]));
assert.equal(raw.f45, Number(tencentFields[34]));
const dom = new Map();
const element = selector => {
  if (!dom.has(selector)) dom.set(selector, {
    textContent: '', title: '', className: '', style: {}, classList: { remove() {} }
  });
  return dom.get(selector);
};
ctx.document.querySelector = element;
run(html.slice(html.indexOf('const $ ='), html.indexOf('function getFallbackNavLabel')));
run(html.slice(html.indexOf('let liveData ='), html.indexOf('function applySummary(')));
ctx.raw = raw;
for (const [now, showTodayOhlc] of [
  ['2027-01-01T02:00:00-05:00', false],
  ['2027-01-01T15:21:00+08:00', false],
  ['2026-12-31T16:01:00-05:00', true],
  // Beijing is already Jan 1, but New York is still Dec 31: use the symbol's market date.
  ['2027-01-01T09:00:00+08:00', true]
]) {
  clock = Date.parse(now);
  const candidate = json(`createQuoteCandidate(${qqqm}, raw, "tencent")`);
  assert.equal(candidate.stale, false);
  assert.equal(candidate.valid, true);
  assert.equal(candidate.sessionState, 'closed');
  assert.equal(candidate.quoteTime, '2026-12-31 16:00:01');
  ctx.candidate = candidate;
  run(`applyLive(${qqqm}, candidate, false)`);
  assert.equal(element('#px-QQQM').textContent, '272.840');
  assert.equal(json('liveData.QQQM.stale'), false);
  assert.match(element('#cg-QQQM').textContent, /最近常规收盘/);
  assert.match(element('#qn-QQQM').textContent, /2026-12-31 16:00:01.*美东/);
  assert.equal(element('#op-QQQM').textContent, showTodayOhlc ? '275.200' : '--');
  assert.equal(element('#hl-QQQM').textContent, showTodayOhlc ? '275.630 / 270.550' : '-- / --');
  if (!showTodayOhlc) {
    assert.match(element('#op-QQQM').title, /非当前美东日期/);
    assert.match(element('#hl-QQQM').title, /非当前美东日期/);
  }
}
// Rendering an old valid close must not rewrite its source OHLC or invalidate its price.
assert.deepEqual(raw, {
  f43: 272.84, f60: 275.75, f46: 275.2, f44: 275.63,
  f45: 270.55, f47: 3178053, quoteTime: '2026-12-31 16:00:01'
});
clock = Date.parse('2027-01-01T15:21:00+08:00');
async function checkRendering() {
  assert.deepEqual(JSON.parse(JSON.stringify(await run(`loadOfficialNavHistory(${qqqm})`))), []);
  assert.equal(run(`renderStaticHistory(${qqqm})`), true);
  assert.match(run(`${qqqm}.historySource`), /Yahoo未复权核验2026-12-31.*腾讯常规收盘补齐截至2026-12-31/);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.rendered)), expected);
  await run(`loadHistoryAndRender(${qqqm})`);
  assert.match(run(`${qqqm}.historySource`), /Yahoo未复权核验2026-12-31.*腾讯常规收盘补齐截至2026-12-31/);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.rendered)), expected);
  console.log('PASS: QQQM 251 own raw Yahoo closes by New York date; fixed targets; comparison-only zero holdings/NAV/IOPV; null premium column; adjusted-cache rejection; no New Year holiday closes; New York-date OHLC gating preserves valid recent close; static/async source labels and 3 script versions');
}
checkRendering().catch(error => { console.error(error); process.exitCode = 1; });
