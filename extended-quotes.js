/* Tencent's timestamped extended-session quotes. Never infer them from regular quote fields. */
/* global fetchTencentQuotes, validPositive, getQuoteStamp, getMarketDate, getSessionCloseMinutes, isUsTradingDate */
function fetchUsExtended(items) {
  return Promise.all(items.filter(p => p.isUsStock).map(p => new Promise(resolve => {
    const key = 'etf_extended_' + p.code + '_' + Date.now();
    const script = document.createElement('script');
    let settled = false;
    p.extSnapshot = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        const raw = window[key]?.data?.['us' + p.code]?.pandata;
        const price = Number(raw?.last);
        const time = String(raw?.time || '');
        if (validPositive(price) && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(time) &&
            ['before', 'after'].includes(raw?.tag)) {
          p.extSnapshot = {price, time, tag:raw.tag};
        }
      } catch (error) { console.warn('Extended quote unavailable:', p.code, error.message); }
      delete window[key];
      script.remove();
      resolve();
    };
    const timer = setTimeout(finish, 5000);
    script.onload = finish;
    script.onerror = finish;
    script.src = 'https://web.ifzq.gtimg.cn/appstock/app/usfqkline/get?param=us' +
      encodeURIComponent(p.code) + ',day,,,2,qfq&_var=' + key + '&_=' + Date.now();
    document.head.appendChild(script);
  })));
}
function fetchTencent(items, cb) {
  Promise.all([
    new Promise(resolve => fetchTencentQuotes(items, resolve)),
    fetchUsExtended(items)
  ]).then(([quotes]) => cb(quotes));
}
Object.assign(window, {fetchTencent});

// Validate extended quotes against their own session and the dated regular quote.
function getExtendedSnapshot(item, regular, now = new Date()) {
  const snapshot = item.extSnapshot;
  const validStamp = stamp => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(stamp || '');
  if (!snapshot || regular.stale || !validPositive(regular.f43) || !validPositive(snapshot.price) ||
      !validStamp(regular.quoteTime) || !validStamp(snapshot.time)) return null;
  const date = snapshot.time.slice(0, 10), regularDate = regular.quoteTime.slice(0, 10);
  const latestAllowed = getQuoteStamp(item, {f86:(now.getTime() + 120000) / 1000});
  if (date > getMarketDate(item, now) || snapshot.time > latestAllowed || snapshot.time < regular.quoteTime) return null;
  const minutes = Number(snapshot.time.slice(11, 13)) * 60 + Number(snapshot.time.slice(14, 16));
  const closeMinutes = getSessionCloseMinutes(item, date);
  if (!isUsTradingDate(date) || date !== getMarketDate(item, now) ||
      snapshot.tag !== getExtendedSessionState(now)) return null;
  // A response from a previous session is not today's pre/post-market quote.
  if (snapshot.tag === 'after' && date === regularDate && minutes >= closeMinutes && minutes < 1200) return snapshot;
  if (snapshot.tag === 'before' && date > regularDate && date === getMarketDate(item, now) &&
      minutes >= 240 && minutes < 570) return snapshot;
  return null;
}
// Which US extended window is open right now (New York clock): 'before' 04:00-09:30,
// 'after' from the regular close, 'off' outside both or on a non-trading day.
function getExtendedSessionState(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now);
  const part = type => parts.find(value => value.type === type).value;
  const date = `${part('year')}-${part('month')}-${part('day')}`;
  if (!isUsTradingDate(date)) return 'off';
  const minutes = Number(part('hour')) * 60 + Number(part('minute'));
  if (minutes >= 240 && minutes < 570) return 'before';
  if (minutes >= getSessionCloseMinutes({isUsStock:true}, date) && minutes < 1200) return 'after';
  return 'off';
}
Object.assign(window, {getExtendedSnapshot, getExtendedSessionState});
