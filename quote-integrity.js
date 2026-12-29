/* Shared, timezone-independent quote validation. Missing values are never fabricated. */
/* global fmt */
/* exported fmtMetric, isIopvCurrent, createQuoteCandidate, pickBestQuote, weightedBuyPremium, tradeProfit, quoteNote, cleanupEtfCache, inheritCurrentHalt */
const ETF_TARGET_CODES = Object.freeze(['513390', '159655', '159501', 'QQQM']);
// A missing/mistaken caller flag must never turn QQQM into an A-share ETF.
function isUsEtf(item) { return item.code === 'QQQM' || item.isUsStock === true; }
// Nasdaq/NYSE published US equity calendars; all dates and cutoffs are New York local.
// https://www.nasdaq.com/market-activity/stock-market-holiday-schedule
// https://www.nyse.com/markets/hours-calendars
const US_MARKET_HOLIDAYS = new Set([
  '2026-01-01','2026-01-19','2026-02-16','2026-04-03','2026-05-25',
  '2026-06-19','2026-07-03','2026-09-07','2026-11-26','2026-12-25',
  '2027-01-01','2027-01-18','2027-02-15','2027-03-26','2027-05-31',
  '2027-06-18','2027-07-05','2027-09-06','2027-11-25','2027-12-24',
  '2028-01-17','2028-02-21','2028-04-14','2028-05-29','2028-06-19',
  '2028-07-04','2028-09-04','2028-11-23','2028-12-25'
]);
const US_EARLY_CLOSE_DATES = new Set(['2026-11-27','2026-12-24','2027-11-26','2028-07-03','2028-11-24']);
// SSE/SZSE official 2027 closures checked on 2026-12-29; retain the verified 2026 table.
// https://www.sse.com.cn/disclosure/dealinstruc/closed/c/c_20261224_10842072.shtml
// http://www.szse.cn/English/services/trading/calendar/t20261225_624563.html
// Weekend-adjusted "make-up" workdays are never exchange trading days, so weekday exclusion comes first.
// http://www.ciis.com.hk/hongkong/sc/aboutus/transactioncalendar/index.shtml
const CN_MARKET_HOLIDAYS = new Set([
  '2026-01-01','2026-01-02','2026-02-16','2026-02-17','2026-02-18','2026-02-19',
  '2026-02-20','2026-02-23','2026-04-06','2026-05-01','2026-05-04','2026-05-05',
  '2026-06-19','2026-09-25','2026-10-01','2026-10-02','2026-10-05','2026-10-06','2026-10-07',
  '2027-01-01','2027-02-05','2027-02-08','2027-02-09','2027-02-10','2027-02-11','2027-02-12',
  '2027-04-05','2027-05-03','2027-05-04','2027-05-05','2027-06-09','2027-09-15',
  '2027-10-01','2027-10-04','2027-10-05','2027-10-06','2027-10-07'
]);
function isChinaTradingDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return false;
  const day = new Date(date + 'T12:00:00Z').getUTCDay();
  if (!(day >= 1 && day <= 5)) return false;
  // Never treat a not-yet-covered future year as known-open. Earlier historical rows retain legacy compatibility.
  if (date.slice(0,4) > '2027') return false;
  return !CN_MARKET_HOLIDAYS.has(date);
}
function isUsTradingDate(date) {
  const day = new Date(date + 'T12:00:00Z').getUTCDay();
  return day >= 1 && day <= 5 && !US_MARKET_HOLIDAYS.has(date);
}
function getSessionCloseMinutes(item, date) {
  return isUsEtf(item) ? (US_EARLY_CLOSE_DATES.has(date) ? 780 : 960) : 900;
}
function getExpectedUsCloseDate(now = new Date()) {
  const current = getMarketDate({isUsStock:true}, now);
  const stamp = getQuoteStamp({isUsStock:true}, {f86:now.getTime() / 1000});
  const minutes = Number(stamp.slice(11,13)) * 60 + Number(stamp.slice(14,16));
  let date = new Date(current + 'T12:00:00Z');
  if (!isUsTradingDate(current) || minutes < getSessionCloseMinutes({isUsStock:true}, current)) date.setUTCDate(date.getUTCDate() - 1);
  for (let i = 0; i < 14; i++, date.setUTCDate(date.getUTCDate() - 1)) {
    const candidate = date.toISOString().slice(0,10);
    if (isUsTradingDate(candidate)) return candidate;
  }
  return '';
}
function cleanupEtfCache() {
  try {
    Array.from({length:localStorage.length}, (_, i) => localStorage.key(i))
      .filter(key => /^etf-(?:closes|iopv)-v1-/.test(key))
      .filter(key => !ETF_TARGET_CODES.includes(key.replace(/^etf-(?:closes|iopv)-v1-/, '')) || key === 'etf-iopv-v1-QQQM')
      .forEach(key => localStorage.removeItem(key));
  } catch { /* Storage restrictions must not block a cold-browser load. */ }
}
function getBeijingNow(now = new Date()) {
  return new Date(now.getTime() + 480 * 60000);
}
function isChinaTradingTime(now = new Date()) {
  const bj = getBeijingNow(now);
  const minutes = bj.getUTCHours() * 60 + bj.getUTCMinutes();
  return isChinaTradingDate(bj.toISOString().slice(0, 10)) &&
    ((minutes >= 570 && minutes < 690) || (minutes >= 780 && minutes < 900));
}
function toNum(v) {
  if (v === null || v === undefined || typeof v === 'boolean' || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function validPositive(v) { return Number.isFinite(v) && v > 0; }
function fmtMetric(v, digits = 3) { return validPositive(v) ? fmt(v, digits) : '--'; }
function getMarketDate(p, now = new Date()) {
  if (!isUsEtf(p)) return getBeijingNow(now).toISOString().slice(0, 10);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const value = type => parts.find(part => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function getQuoteStamp(p, raw) {
  const stamp = String(raw.quoteTime || '');
  if (/^\d{14}$/.test(stamp)) {
    return `${stamp.slice(0,4)}-${stamp.slice(4,6)}-${stamp.slice(6,8)} ${stamp.slice(8,10)}:${stamp.slice(10,12)}:${stamp.slice(12,14)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(stamp)) return stamp.slice(0,19);
  if (validPositive(toNum(raw.f86))) {
    const instant = new Date(Number(raw.f86) * 1000);
    if (isUsEtf(p)) {
      const parts = new Intl.DateTimeFormat('en-US', {timeZone:'America/New_York',
        year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(instant);
      const part = type => parts.find(value => value.type === type).value;
      return `${part('year')}-${part('month')}-${part('day')} ${part('hour')}:${part('minute')}:${part('second')}`;
    }
    return getBeijingNow(instant).toISOString().slice(0,19).replace('T',' ');
  }
  return '';
}
function isIopvCurrent(p, iopv, quoteTime, now = new Date()) {
  if (isUsEtf(p) || !validPositive(iopv) || !quoteTime || quoteTime.slice(0,10) !== getMarketDate(p, now) ||
      !isChinaTradingDate(quoteTime.slice(0,10))) return false;
  const age = now.getTime() - Date.parse(quoteTime.replace(' ', 'T') + '+08:00');
  if (!Number.isFinite(age) || age < -120000) return false;
  if (isChinaTradingTime(now)) return age <= 180000;
  const bj = getBeijingNow(now), minutes = bj.getUTCHours() * 60 + bj.getUTCMinutes();
  const quoteMinutes = Number(quoteTime.slice(11,13)) * 60 + Number(quoteTime.slice(14,16));
  // Lunch retains the last intraday estimate; after 15:00 use a labelled closing IOPV.
  return minutes >= 690 && minutes < 780 && quoteMinutes >= 687 && quoteMinutes <= minutes + 2;
}
function createQuoteCandidate(p, raw, source, now = new Date()) {
  if (!raw || (p.code && !ETF_TARGET_CODES.includes(p.code))) return null;
  const pre = toNum(raw.f60), actual = toNum(raw.f43);
  const open = toNum(raw.f46), high = toNum(raw.f44), low = toNum(raw.f45);
  const volume = toNum(raw.f47 ?? raw.volume), amount = toNum(raw.f48 ?? raw.amount);
  const quoteTime = getQuoteStamp(p, raw), quoteDate = quoteTime.slice(0,10);
  // Tencent updates its response timestamp during suspension; it is not a trade time.
  const suspended = !isUsEtf(p) && String(raw.status || '').trim().toUpperCase() === 'S' &&
    quoteDate === getMarketDate(p, now);
  const price = validPositive(actual) ? actual : pre;
  const noTrades = (volume !== null && volume <= 0) ||
    (!validPositive(open) && !validPositive(high) && !validPositive(low) &&
    !validPositive(volume) && !validPositive(amount));
  const missingPrice = !validPositive(actual);
  let stale = suspended || missingPrice || source === 'kline_fallback';
  let sessionState = 'live';
  if (!isUsEtf(p)) {
    stale = stale || noTrades || !quoteTime || quoteDate !== getMarketDate(p, now) || !isChinaTradingDate(quoteDate);
    if (quoteTime) {
      const closeMinutes = getSessionCloseMinutes(p, quoteDate);
      const quoteMinutes = Number(quoteTime.slice(11,13)) * 60 + Number(quoteTime.slice(14,16));
      sessionState = quoteMinutes >= closeMinutes ? 'closed' : 'live';
      // After 15:00 a same-day intraday tick is no longer current; only the closing print may stay fresh.
      const bj = getBeijingNow(now);
      const bjMinutes = bj.getUTCHours() * 60 + bj.getUTCMinutes();
      if (bjMinutes >= closeMinutes && quoteDate === getMarketDate(p, now)) {
        stale = stale || !(quoteMinutes >= closeMinutes);
      }
      // During lunch only the morning's final print remains usable; a frozen 09:xx tick is stale.
      if (bjMinutes >= 690 && bjMinutes < 780 && quoteDate === getMarketDate(p, now)) {
        stale = stale || quoteMinutes < 687 || quoteMinutes > bjMinutes + 2;
      }
    }
    if (isChinaTradingTime(now) && quoteDate) {
      const age = now.getTime() - Date.parse(quoteTime.replace(' ', 'T') + '+08:00');
      stale = stale || quoteDate !== getMarketDate(p, now) || !Number.isFinite(age) || age > 180000 || age < -120000;
    }
  } else {
    // Completed-session quotes remain useful outside the session, but are never live quotes.
    const marketStamp = getQuoteStamp(p, {f86:now.getTime() / 1000});
    const marketDate = marketStamp.slice(0,10);
    const minutes = Number(marketStamp.slice(11,13)) * 60 + Number(marketStamp.slice(14,16));
    const openNow = isUsTradingDate(marketDate) && minutes >= 570 && minutes < getSessionCloseMinutes(p, marketDate);
    const quoteMinutes = Number(quoteTime.slice(11,13)) * 60 + Number(quoteTime.slice(14,16));
    sessionState = quoteMinutes >= getSessionCloseMinutes(p, quoteDate) ? 'closed' : 'live';
    const gap = (Date.parse(marketDate) - Date.parse(quoteDate)) / 86400000;
    const latestAllowed = getQuoteStamp(p, {f86:(now.getTime() + 120000) / 1000});
    stale = stale || noTrades || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(quoteTime) ||
      !Number.isFinite(gap) || gap < 0 || gap > 5 || quoteTime > latestAllowed ||
      !isUsTradingDate(quoteDate) || quoteDate < getExpectedUsCloseDate(now) ||
      (openNow && (quoteDate !== marketDate || sessionState === 'closed' ||
        Date.parse(marketStamp.replace(' ', 'T') + 'Z') - Date.parse(quoteTime.replace(' ', 'T') + 'Z') > 180000));
  }
  const chg = validPositive(actual) && validPositive(pre) ? (actual / pre - 1) * 100 : null;
  const extPrice = toNum(raw.f71 ?? raw.extPrice);
  const extChg = validPositive(extPrice) && validPositive(price) ? (extPrice / price - 1) * 100 : null;
  return { f43: price, f60: pre, f46: open, f44: high, f45: low, f170: chg,
    f47: volume, f48: amount, extPrice, extChg, source, stale, suspended, noTrades, missingPrice, quoteTime, sessionState,
    valid: validPositive(price), observedAt: now.getTime() };
}
function inheritCurrentHalt(p, raw, tx, now = new Date()) {
  if(isUsEtf(p) || !raw || !tx || String(tx.status || '').trim().toUpperCase() !== 'S') return raw;
  const txStamp = getQuoteStamp(p, tx);
  const age = now.getTime() - Date.parse(txStamp.replace(' ', 'T') + '+08:00');
  if(txStamp.slice(0,10) !== getMarketDate(p, now) || !Number.isFinite(age) || age < -120000 || age > 180000) return raw;
  const emStamp = getQuoteStamp(p, raw);
  const em = createQuoteCandidate(p, raw, 'eastmoney', now);
  // A newer timestamp with valid trade evidence can demonstrate resumption.
  if(emStamp > txStamp && em && !em.stale && !em.noTrades && !em.missingPrice) return raw;
  return {...raw, status:'S', quoteTime:txStamp, f47:tx.f47, f48:tx.f48};
}
function pickBestQuote(...candidates) {
  const usable = candidates.filter(c => c && c.valid);
  // Prefer the newest valid feed, not an older response merely because it is listed first.
  usable.sort((a,b) => Number(a.stale) - Number(b.stale) ||
    (b.quoteTime || '').localeCompare(a.quoteTime || ''));
  return usable[0] || null;
}
function weightedBuyPremium(trades) {
  const total = trades.reduce((sum, t) => sum + t.amt, 0);
  return total > 0 ? trades.reduce((sum, t) => sum + t.amt * t.prem, 0) / total : null;
}
function tradeProfit(trade, price) { return price * trade.vol - trade.amt; }
function quoteNote(p, d) {
  if (d.suspended) return '停牌中（腾讯状态 S） · 不可成交的参考报价' +
    (d.quoteTime ? ` · 接口响应 ${d.quoteTime} 北京时间（非成交时间）` : '');
  const time = d.quoteTime ? (d.quoteTime.length === 10 ? ` · ${d.quoteTime}（源仅提供日期）` :
    ` · ${d.quoteTime}${isUsEtf(p) ? ' 美东' : ' 北京时间'}`) : ' · 源时间未提供';
  if (d.stale) {
    const label = d.noTrades || d.missingPrice ? '昨收兜底 · 暂无有效成交'
      : (d.sessionState === 'live' ? '盘中旧报价 · 已非实时（仅历史参考）' : '历史报价参考 · 行情待更新');
    return label + time;
  }
  if (isUsEtf(p)) return (d.sessionState === 'closed' ? 'QQQM最近常规收盘（非实时成交）' : '美股自身行情（接口时间）') + time;
  if (p.navIsLunchIopv) return '午间休市 · 最后实采IOPV参考（非实时，估值时点未提供）' + time;
  // A-share close: the 15:00 print is a completed session, never a real-time quote.
  if (d.sessionState === 'closed') {
    return (p.navIsCloseIopv ? '当日收盘报价 · 收盘IOPV口径（接口响应时间，非实时成交） · 实采字段78，IOPV独立估值时点未提供'
      : '当日收盘报价（接口响应时间，非实时成交）') + time;
  }
  return (p.navIsCloseIopv ? '收盘报价（接口响应时间）' : '有效报价') + time;
}

// Public helpers used by index.html's classic scripts.
if (typeof window !== 'undefined') {
  Object.assign(window, { fmtMetric, isIopvCurrent, createQuoteCandidate, pickBestQuote, weightedBuyPremium, tradeProfit, quoteNote });
  Object.assign(window, { cleanupEtfCache, inheritCurrentHalt });
}
// Collectors share the exact same holiday and early-close calendar as the dashboard.
if (typeof module !== 'undefined' && module.exports)
  module.exports = { isUsTradingDate, getSessionCloseMinutes };
