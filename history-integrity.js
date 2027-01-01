/* Completed closes, published-NAV references and timestamped IOPV observations remain separate. */
/* global getMarketDate, getSessionCloseMinutes, isUsTradingDate, isChinaTradingDate, ETF_TARGET_CODES, isUsEtf, validPositive, getStaticHistory, getLatestStaticNavSnapshot, getStaticPublishedNavRows, echarts, renderChart, renderStaticHistory, document, window, localStorage */
/* exported recordIopv, loadHistoryAndRender */
function sanitizeHistory(item, raw, now = new Date()) {
  if (!ETF_TARGET_CODES.includes(item.code)) return [];
  const date = getMarketDate(item, now);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: isUsEtf(item) ? 'America/New_York' : 'Asia/Shanghai',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now);
  const part = type => Number(parts.find(p => p.type === type).value);
  const marketClosed = part('hour') * 60 + part('minute') >= getSessionCloseMinutes(item, date);
  return (Array.isArray(raw) ? raw : []).filter(row => Array.isArray(row) &&
    /^\d{4}-\d{2}-\d{2}$/.test(row[0]) && row[0] >= '2026-01-01' &&
    (row[0] < date || (row[0] === date && marketClosed)) &&
    (isUsEtf(item) ? isUsTradingDate(row[0]) : isChinaTradingDate(row[0])) && validPositive(Number(row[1])))
    .map(row => [row[0], Number(row[1]), isUsEtf(item) || item.code === 'QQQM' ? null :
      (row[2] !== null && row[2] !== undefined && Number.isFinite(Number(row[2])) ? Number(row[2]) : null)]);
}
function combineHistory(item, rows, now = new Date()) {
  const latestCloses = {
    '513390': [['2026-11-05',2.410],['2026-11-06',2.332],['2026-11-09',2.325],['2026-11-10',2.409],['2026-11-11',2.442],['2026-11-12',2.424],['2026-11-13',2.435],['2026-11-16',2.380],['2026-11-17',2.351],['2026-11-18',2.369],['2026-11-19',2.384],['2026-11-20',2.273],['2026-11-23',2.241],['2026-11-24',2.321],['2026-11-25',2.231],['2026-11-26',2.271],['2026-11-27',2.344],['2026-11-30',2.376],['2026-12-01',2.366],['2026-12-02',2.375],['2026-12-03',2.394],['2026-12-04',2.355],['2026-12-07',2.318],['2026-12-08',2.340],['2026-12-09',2.311],['2026-12-10',2.312],['2026-12-11',2.244],['2026-12-14',2.289],['2026-12-15',2.282],['2026-12-16',2.275],['2026-12-17',2.320],['2026-12-18',2.348],['2026-12-21',2.428],['2026-12-22',2.415],['2026-12-23',2.400],['2026-12-24',2.450],['2026-12-25',2.451],['2026-12-28',2.417],['2026-12-29',2.434],['2026-12-30',2.413],['2026-12-31',2.383]],
    '159655': [['2026-11-05',1.998],['2026-11-06',1.936],['2026-11-09',1.949],['2026-11-10',1.995],['2026-11-11',2.001],['2026-11-12',1.999],['2026-11-13',2.004],['2026-11-16',1.970],['2026-11-17',1.937],['2026-11-18',1.941],['2026-11-19',1.941],['2026-11-20',1.854],['2026-11-23',1.845],['2026-11-24',1.898],['2026-11-25',1.854],['2026-11-26',1.873],['2026-11-27',1.926],['2026-11-30',1.929],['2026-12-01',1.918],['2026-12-02',1.930],['2026-12-03',1.954],['2026-12-04',1.923],['2026-12-07',1.910],['2026-12-08',1.927],['2026-12-09',1.914],['2026-12-10',1.948],['2026-12-11',1.887],['2026-12-14',1.915],['2026-12-15',1.917],['2026-12-16',1.893],['2026-12-17',1.896],['2026-12-18',1.906],['2026-12-21',1.940],['2026-12-22',1.952],['2026-12-23',1.954],['2026-12-24',1.987],['2026-12-25',1.994],['2026-12-28',1.968],['2026-12-29',1.970],['2026-12-30',1.951],['2026-12-31',1.924]],
    '159501': [['2026-11-05',2.132],['2026-11-06',2.069],['2026-11-09',2.055],['2026-11-10',2.110],['2026-11-11',2.123],['2026-11-12',2.107],['2026-11-13',2.107],['2026-11-16',2.070],['2026-11-17',2.047],['2026-11-18',2.048],['2026-11-19',2.056],['2026-11-20',1.966],['2026-11-23',1.939],['2026-11-24',2.013],['2026-11-25',1.939],['2026-11-26',1.964],['2026-11-27',2.019],['2026-11-30',2.041],['2026-12-01',2.029],['2026-12-02',2.036],['2026-12-03',2.049],['2026-12-04',2.019],['2026-12-07',1.996],['2026-12-08',2.011],['2026-12-09',1.985],['2026-12-10',1.986],['2026-12-11',1.934],['2026-12-14',1.968],['2026-12-15',1.960],['2026-12-16',1.950],['2026-12-17',1.981],['2026-12-18',2.005],['2026-12-21',2.063],['2026-12-22',2.055],['2026-12-23',2.045],['2026-12-24',2.080],['2026-12-25',2.085],['2026-12-28',2.047],['2026-12-29',2.066],['2026-12-30',2.051],['2026-12-31',2.025]],
    // QQQM own regular closes only; 12/31 16:00:01 ET verified from Tencent raw usQQQM on 2027-01-01; no proxy or extended price.
    'QQQM': [['2026-11-17',270.42],['2026-11-18',271.58],['2026-11-19',265.64],['2026-11-20',251.23],['2026-11-23',267.97],['2026-11-24',262.78],['2026-11-25',261.05],['2026-11-27',268.05],['2026-11-30',270.85],['2026-12-01',275.85],['2026-12-02',274.35],['2026-12-03',276.83],['2026-12-04',269.52],['2026-12-07',265.27],['2026-12-08',267.53],['2026-12-09',269.17],['2026-12-10',260.51],['2026-12-11',263.72],['2026-12-14',260.22],['2026-12-15',257.95],['2026-12-16',263.01],['2026-12-17',274.84],['2026-12-18',279.05],['2026-12-21',279.21],['2026-12-22',275.61],['2026-12-23',278.89],['2026-12-24',280.38],['2026-12-28',279.49],['2026-12-29',277.83],['2026-12-30',275.75],['2026-12-31',272.84]]
  }; // A-share closes through 2026-12-31 (Tencent/Sina OHLC matched), QQQM own raw closes through 12/31 (Yahoo quote.close independently verified on 2027-01-01; Tencent usQQQM regular closes supplement, no proxy). Not IOPV or extended-session prices.
  const map = new Map(sanitizeHistory(item, getStaticHistory(item), now).map(r => [r[0], r]));
  const mergeRow = row => {
    const old = map.get(row[0]);
    // Preserve a premium only when its price is unchanged; otherwise it is a different ratio.
    map.set(row[0], old && row[2] === null && old[1] === row[1] ? [row[0], row[1], old[2]] : row);
  };
  sanitizeHistory(item, latestCloses[item.code] || [], now).forEach(mergeRow);
  const verifiedDates = new Set(map.keys());
  try {
    sanitizeHistory(item, JSON.parse(localStorage.getItem('etf-closes-v1-' + item.code) || '[]'), now)
      .filter(row => !map.has(row[0])).forEach(mergeRow);
  } catch { /* Corrupt or unavailable browser cache must not block verified closes. */ }
  // Live samples may supersede unverified cache dates, never a checked static/closing price.
  sanitizeHistory(item, rows, now).filter(row => !verifiedDates.has(row[0])).forEach(mergeRow);
  return Array.from(map.values()).sort((a,b) => a[0].localeCompare(b[0]));
}
function buildHistoricalReferenceRows(rows, officialNavRows = [], item) {
  // A corrupted caller cache must never create an A-share NAV ratio for QQQM or an alien symbol.
  if (item && (isUsEtf(item) || !ETF_TARGET_CODES.includes(item.code)))
    return rows.map(row => [row[0], row[1], null]);
  if (!Array.isArray(officialNavRows) || !officialNavRows.length) return rows;
  const navRows = officialNavRows.filter(row => Array.isArray(row) &&
    /^\d{4}-\d{2}-\d{2}$/.test(row[0]) && validPositive(Number(row[1])))
    .map(row => [row[0], Number(row[1])]).sort((a,b) => a[0].localeCompare(b[0]));
  let latestNav = null;
  let index = 0;
  return rows.map(row => {
    // Retrospective T-date NAV reference, not the publication time or a real-time IOPV.
    // Missing valuation dates carry the preceding NAV; later valuation dates never backfill.
    while (index < navRows.length && navRows[index][0] <= row[0]) latestNav = navRows[index++][1];
    if (validPositive(latestNav)) return [row[0], row[1], (row[1] / latestNav - 1) * 100];
    return [row[0], row[1], row[2] ?? null];
  });
}
let officialNavQueue = Promise.resolve();
function loadOfficialNavHistory(item) {
  if (isUsEtf(item) || !ETF_TARGET_CODES.includes(item.code)) return Promise.resolve([]);
  officialNavQueue = officialNavQueue.then(() => new Promise(resolve => {
    const previousGlobal = window.Data_netWorthTrend;
    window.Data_netWorthTrend = undefined;
    const script = document.createElement('script');
    let settled = false;
    const timeout = setTimeout(() => finish([]), 8000);
    const finish = rows => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      window.Data_netWorthTrend = previousGlobal;
      script.remove();
      resolve(rows);
    };
    script.onload = () => {
      try {
        const rows = (Array.isArray(window.Data_netWorthTrend) ? window.Data_netWorthTrend : [])
          .filter(point => point && Number.isFinite(point.x) && validPositive(Number(point.y)))
          .map(point => [getMarketDate({isUsStock:false}, new Date(point.x)), Number(point.y)])
          .sort((a,b) => a[0].localeCompare(b[0]));
        finish(rows);
      } catch (error) {
        console.warn('Official NAV parse failed:', item.code, error.message);
        finish([]);
      }
    };
    script.onerror = () => {
      console.warn('Official NAV unavailable:', item.code);
      finish([]);
    };
    script.src = `https://fund.eastmoney.com/pingzhongdata/${item.code}.js?v=${Date.now()}`;
    document.head.appendChild(script);
  })).catch(() => []);
  return officialNavQueue;
}
function recordCompletedClose(item, quote, now = new Date()) {
  // Reuse the working quote feed; never rely on the blocked K-line JSONP endpoint.
  // Only a dated, valid regular-session closing quote can become a daily close.
  if (!quote || quote.stale || quote.suspended || quote.missingPrice || quote.noTrades || !validPositive(quote.f43)) return false;
  const stamp = quote.quoteTime || '';
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(stamp)) return false;
  const minutes = Number(stamp.slice(11,13)) * 60 + Number(stamp.slice(14,16));
  const closeMinutes = getSessionCloseMinutes(item, stamp.slice(0,10));
  if (minutes < closeMinutes || minutes > closeMinutes + (isUsEtf(item) ? 10 : 35)) return false;
  if (!isUsEtf(item) && stamp.slice(0,10) !== getMarketDate(item, now)) return false;
  const sampled = sanitizeHistory(item, [[stamp.slice(0,10), quote.f43, null]], now);
  if (!sampled.length) return false;
  const rows = combineHistory(item, sampled, now);
  try { localStorage.setItem('etf-closes-v1-' + item.code, JSON.stringify(rows.map(r => [r[0],r[1]]))); } catch {}
  item.hasSampledClose = true;
  const container = document.getElementById('chart-' + item.code);
  const chart = container ? echarts.getInstanceByDom(container) : null;
  if (chart) renderChart(item, buildHistoricalReferenceRows(rows,
    item.officialNavRows?.length ? item.officialNavRows : getStaticPublishedNavRows(item.code), item));
  return true;
}
function readIopvArchive(item, now = new Date()) {
  if (isUsEtf(item) || item.code === 'QQQM' || !ETF_TARGET_CODES.includes(item.code)) return [];
  // Actual Tencent responses captured during close patrols, not backfilled NAV.
  // Raw close patrol payloads through 12/31 are in tests/fixtures; absent dates are never NAV-backfilled.
  // The timestamp is the quote/collection response time, not an independent IOPV valuation time.
  const verified = {
    '513390': [['2026-11-16 15:10:20', 2.380, 2.0973], ['2026-11-17 15:08:26', 2.351, 2.0411], ['2026-11-18 15:10:37', 2.369, 2.0261], ['2026-11-19 15:11:05', 2.384, 2.0343], ['2026-11-20 15:09:55', 2.273, 2.0342], ['2026-11-23 15:07:33', 2.241, 1.8791], ['2026-11-24 15:21:23', 2.321, 2.0074], ['2026-11-25 15:10:41', 2.231, 1.9667], ['2026-11-26 15:09:01', 2.271, 1.9535], ['2026-11-27 15:09:16', 2.344, 1.9538], ['2026-11-30 15:07:40', 2.376, 2.0041], ['2026-12-01 15:16:04', 2.366, 2.0294], ['2026-12-02 15:05:53', 2.375, 2.0633], ['2026-12-03 15:11:35', 2.394, 2.0517], ['2026-12-04 15:09:06', 2.355, 2.0694], ['2026-12-07 15:12:02', 2.318, 2.0158], ['2026-12-08 15:13:00', 2.340, 1.9837], ['2026-12-09 15:11:31', 2.311, 2.0013], ['2026-12-11 15:09:12', 2.244, 1.9476], ['2026-12-14 15:10:35', 2.289, 1.9737], ['2026-12-15 15:09:32', 2.282, 1.9458], ['2026-12-16 15:07:58', 2.275, 1.9294], ['2026-12-17 15:10:22', 2.320, 1.9686], ['2026-12-18 15:09:05', 2.348, 2.0556], ['2026-12-21 15:07:58', 2.428, 2.0858], ['2026-12-22 15:09:29', 2.415, 2.0916], ['2026-12-23 15:09:30', 2.400, 2.0636], ['2026-12-24 15:07:15', 2.450, 2.0893], ['2026-12-25 15:11:23', 2.451, 2.0984], ['2026-12-28 15:08:00', 2.417, 2.0972], ['2026-12-29 15:07:18', 2.434, 2.0917], ['2026-12-30 15:06:02', 2.413, 2.0785], ['2026-12-31 15:10:07', 2.383, 2.0634]],
    '159655': [['2026-11-16 15:10:15', 1.970, 1.8370], ['2026-11-17 15:08:30', 1.937, 1.8016], ['2026-11-18 15:10:18', 1.941, 1.7822], ['2026-11-19 15:11:00', 1.941, 1.7778], ['2026-11-20 15:09:48', 1.854, 1.7779], ['2026-11-23 15:07:33', 1.845, 1.6804], ['2026-11-24 15:21:30', 1.898, 1.7568], ['2026-11-25 15:10:27', 1.854, 1.7476], ['2026-11-26 15:08:51', 1.873, 1.7456], ['2026-11-27 15:08:45', 1.926, 1.7421], ['2026-11-30 15:07:30', 1.929, 1.7684], ['2026-12-01 15:16:03', 1.918, 1.7797], ['2026-12-02 15:05:30', 1.930, 1.7943], ['2026-12-03 15:11:30', 1.954, 1.7953], ['2026-12-04 15:09:00', 1.923, 1.7972], ['2026-12-07 15:12:15', 1.910, 1.7734], ['2026-12-08 15:12:18', 1.927, 1.7540], ['2026-12-09 15:10:45', 1.914, 1.7641], ['2026-12-11 15:09:00', 1.887, 1.7124], ['2026-12-14 15:10:39', 1.915, 1.7190], ['2026-12-15 15:09:21', 1.917, 1.7015], ['2026-12-16 15:07:51', 1.893, 1.6824], ['2026-12-17 15:10:30', 1.896, 1.7049], ['2026-12-18 15:08:54', 1.906, 1.7598], ['2026-12-21 15:07:42', 1.940, 1.7829], ['2026-12-22 15:09:30', 1.952, 1.7960], ['2026-12-23 15:09:21', 1.954, 1.7884], ['2026-12-24 15:06:57', 1.987, 1.8019], ['2026-12-25 15:11:18', 1.994, 1.8085], ['2026-12-28 15:08:00', 1.968, 1.8093], ['2026-12-29 15:07:00', 1.970, 1.8065], ['2026-12-30 15:05:51', 1.951, 1.7974], ['2026-12-31 15:10:00', 1.924, 1.7797]],
    '159501': [['2026-11-16 15:10:00', 2.070, 1.7555], ['2026-11-17 15:08:30', 2.047, 1.7085], ['2026-11-18 15:10:15', 2.048, 1.6959], ['2026-11-19 15:10:54', 2.056, 1.7026], ['2026-11-20 15:09:45', 1.966, 1.7026], ['2026-11-23 15:07:30', 1.939, 1.5724], ['2026-11-24 15:21:30', 2.013, 1.6796], ['2026-11-25 15:10:30', 1.939, 1.6461], ['2026-11-26 15:08:39', 1.964, 1.6349], ['2026-11-27 15:08:45', 2.019, 1.6351], ['2026-11-30 15:07:45', 2.041, 1.6772], ['2026-12-01 15:16:00', 2.029, 1.6985], ['2026-12-02 15:05:21', 2.036, 1.7269], ['2026-12-03 15:10:57', 2.049, 1.7173], ['2026-12-04 15:09:06', 2.019, 1.7320], ['2026-12-07 15:12:00', 1.996, 1.6873], ['2026-12-08 15:12:45', 2.011, 1.6603], ['2026-12-09 15:10:48', 1.985, 1.6748], ['2026-12-11 15:08:45', 1.934, 1.6300], ['2026-12-14 15:10:21', 1.968, 1.6517], ['2026-12-15 15:09:12', 1.960, 1.6283], ['2026-12-16 15:07:45', 1.950, 1.6146], ['2026-12-17 15:10:15', 1.981, 1.6472], ['2026-12-18 15:08:45', 2.005, 1.7201], ['2026-12-21 15:07:45', 2.063, 1.7457], ['2026-12-22 15:09:09', 2.055, 1.7508], ['2026-12-23 15:09:15', 2.045, 1.7269], ['2026-12-24 15:06:30', 2.080, 1.7487], ['2026-12-25 15:11:30', 2.085, 1.7562], ['2026-12-28 15:08:00', 2.047, 1.7552], ['2026-12-29 15:07:15', 2.066, 1.7506], ['2026-12-30 15:05:45', 2.051, 1.7395], ['2026-12-31 15:10:00', 2.025, 1.7268]]
  };
  let local = [];
  try { local = JSON.parse(localStorage.getItem('etf-iopv-v1-' + item.code) || '[]'); } catch {}
  const validRows = rows => rows.filter(r => Array.isArray(r) &&
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(r[0]) &&
    isChinaTradingDate(r[0].slice(0,10)) &&
    Date.parse(r[0].replace(' ', 'T') + '+08:00') <= now.getTime() &&
    validPositive(r[1]) && validPositive(r[2]));
  const official = validRows(verified[item.code] || []);
  const verifiedDates = new Set(official.map(row => row[0].slice(0,10)));
  // Verified patrol closes take precedence by date, not merely identical timestamps.
  // Retain intraday observations, but never let later local cache entries rewrite a verified close.
  const saved = validRows(Array.isArray(local) ? local : []).filter(row => {
    const minutes = Number(row[0].slice(11,13)) * 60 + Number(row[0].slice(14,16));
    // Local close samples need collection provenance; legacy triples must never become a close IOPV.
    const meta = row[3];
    const navMs = meta && Date.parse(String(meta.navTime).replace(' ', 'T') + '+08:00');
    const quoteMs = Date.parse(row[0].replace(' ', 'T') + '+08:00');
    const collectedMs = meta && Date.parse(meta.collectedAt);
    const checkedClose = meta && meta.source === 'tencent-iopv-v2' && typeof meta.navTime === 'string' &&
      meta.navTime === row[0] && Number.isFinite(navMs) && Number.isFinite(collectedMs) &&
      Math.abs(navMs - quoteMs) <= 180000 && collectedMs >= quoteMs && collectedMs - quoteMs <= 180000 &&
      collectedMs <= now.getTime();
    return minutes >= 570 && minutes <= 935 &&
      (minutes < 900 || (!verifiedDates.has(row[0].slice(0,10)) && checkedClose));
  });
  return Array.from(new Map([...saved, ...official].map(r => [r[0], r])).values())
    .sort((a,b) => a[0].localeCompare(b[0])).slice(-1000);
}
function getArchivedCloseIopv(item, date, now = new Date()) {
  const rows = readIopvArchive(item, now);
  for (let i = rows.length - 1; i >= 0; i--) {
    const minutes = Number(rows[i][0].slice(11,13)) * 60 + Number(rows[i][0].slice(14,16));
    if (rows[i][0].slice(0, 10) === date && minutes >= 900 && minutes <= 935) return rows[i];
  }
  return null;
}
function recordIopv(item, quote, now = new Date()) {
  if (isUsEtf(item) || !ETF_TARGET_CODES.includes(item.code) || quote.stale || quote.suspended ||
      quote.noTrades || quote.missingPrice || !validPositive(quote.f43) ||
      !(item.navIsLatest || item.navIsCloseIopv) || !quote.quoteTime || !validPositive(item.nav)) return;
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(quote.quoteTime)) return;
  const stamp = quote.quoteTime.replace(' ', 'T') + '+08:00';
  const navStamp = item.navFallbackDate || '';
  const sourceTime = Date.parse(stamp);
  const navTime = Date.parse(navStamp.replace(' ', 'T') + '+08:00');
  const today = getMarketDate(item, now);
  const minutes = Number(quote.quoteTime.slice(11,13)) * 60 + Number(quote.quoteTime.slice(14,16));
  if (!isChinaTradingDate(today) || quote.quoteTime.slice(0,10) !== today ||
      navStamp.slice(0,10) !== today || !Number.isFinite(sourceTime) || !Number.isFinite(navTime) ||
      sourceTime > now.getTime() || navTime > now.getTime() || minutes < 570 || minutes > 935 ||
      Math.abs(navTime - sourceTime) > 180000 || now.getTime() - sourceTime > 180000) return;
  // An archived IOPV cannot be paired with a newer price and relabelled as a new sample.
  if (navStamp !== quote.quoteTime) return;
  const rows = readIopvArchive(item, now);
  const row = [quote.quoteTime, quote.f43, item.nav,
    {source:'tencent-iopv-v2', navTime:navStamp, collectedAt:now.toISOString()}];
  const last = rows[rows.length - 1];
  if (last && last[0] === row[0]) rows[rows.length - 1] = row;
  else rows.push(row);
  try { localStorage.setItem('etf-iopv-v1-' + item.code, JSON.stringify(rows.slice(-1000))); } catch {}
  const container = document.getElementById('chart-' + item.code);
  const chart = container ? echarts.getInstanceByDom(container) : null;
  if (chart && chart.__priceRows) renderChart(item, chart.__priceRows);
}
async function loadHistoryAndRender(item) {
  renderStaticHistory(item);
  const liveNavRows = await loadOfficialNavHistory(item);
  const cached = typeof getLatestStaticNavSnapshot === 'function' ? getLatestStaticNavSnapshot(item.code) : null;
  const staticNavRows = typeof getStaticPublishedNavRows === 'function' ? getStaticPublishedNavRows(item.code) : [];
  const navMap = new Map(staticNavRows.length ? staticNavRows : (cached ? [[cached.date, cached.nav]] : []));
  liveNavRows.forEach(row => {
    if (!Array.isArray(row) || !/^\d{4}-\d{2}-\d{2}$/.test(row[0]) ||
        row[0] < '2026-01-01' || row[0] > getMarketDate(item) ||
        !isChinaTradingDate(row[0]) || !validPositive(Number(row[1]))) return;
    // Checked unit NAV has priority: a remote correction must not silently shift the reference curve.
    if (!navMap.has(row[0])) navMap.set(row[0], Number(row[1]));
    else if (Math.abs(navMap.get(row[0]) - Number(row[1])) > 0.00005)
      console.warn('Published NAV conflict; retaining verified value:', item.code, row[0]);
  });
  const officialNavRows = Array.from(navMap).sort((a,b) => a[0].localeCompare(b[0]));
  item.officialNavRows = officialNavRows;
  const rows = buildHistoricalReferenceRows(combineHistory(item, []), officialNavRows, item);
  const priceSource = item.hasSampledClose ? '已核验收盘缓存 / 行情实采' : '已核验收盘缓存';
  const navDate = officialNavRows.length ? officialNavRows.at(-1)[0] : '';
  const lastCloseDate = rows.length ? rows.at(-1)[0] : '暂无已完成收盘';
  item.historySource = isUsEtf(item) ? `QQQM自身历史缓存（Yahoo未复权核验2026-12-31 / 腾讯常规收盘补齐截至${lastCloseDate}） / ` + priceSource : priceSource +
    (navDate ? ` / 东财已公布净值截至${navDate}（未披露日沿用参考）` : ' / 历史参考溢价缓存');
  renderChart(item, rows);
}
Object.assign(window, { getArchivedCloseIopv, recordIopv, recordCompletedClose, loadHistoryAndRender });
