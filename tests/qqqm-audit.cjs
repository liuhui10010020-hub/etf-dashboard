'use strict';
const assert=require('node:assert/strict'),audit=require('../tools/qqqm-audit.cjs');
const quote={code:'QQQM',price:279.21,volume:5625411,quoteTime:'2026-12-21 16:00:01'};
const options={source:'Yahoo QQQM',fallbackSource:'Tencent usQQQM'};
const make=(close,symbol='QQQM')=>({meta:{symbol,currency:'USD'},timestamp:[Date.parse('2026-12-21T21:00:00Z')/1000],indicators:{quote:[{close:[close]}]}});
assert.equal(audit(make(279.21),quote,options).source,options.source);
for(const close of [null,undefined,0,NaN]){
 const fallback=audit(make(close),quote,options);assert.equal(fallback.close,279.21);assert.equal(fallback.source,options.fallbackSource);assert.match(fallback.yahooError,/unpublished/);
}
assert.throws(()=>audit(make(280),quote,options),/cross-check mismatch/);
assert.throws(()=>audit(make(279.21,'QQQ'),quote,options));
assert.throws(()=>audit(null,{...quote,code:'QQQ'},options));
assert.throws(()=>audit(null,{...quote,quoteTime:'2026-12-21 15:59:59'},options),/completed regular close/);
assert.throws(()=>audit(null,{...quote,volume:0},options));
console.log('PASS: QQQM unpublished Yahoo bars fall back only to actual own regular close; proxy, mismatched finite bars and incomplete quotes rejected');

for(const date of ['2026-11-27','2026-12-24']){
 const early={...quote,quoteTime:date+' 13:00:02'};
 assert.equal(audit(null,early,options).date,date);
 assert.throws(()=>audit(null,{...early,quoteTime:date+' 16:00:01'},options),/completed regular close/);
}
for(const stamp of ['2026-12-19 16:00:01','2026-12-25 16:00:01','2026-12-24 12:59:59','2026-12-21 13:00:01'])
 assert.throws(()=>audit(null,{...quote,quoteTime:stamp},options),/completed regular close/);
for(const data of [
 {...make(279.21),timestamp:[]},
 {...make(279.21),timestamp:undefined},
 {...make(279.21),timestamp:[NaN]},
 {...make(279.21),indicators:{}},
 {...make(279.21),timestamp:[Date.parse('2026-12-18T21:00:00Z')/1000]}
]) assert.equal(audit(data,quote,options).source,options.fallbackSource);
console.log('PASS: QQQM audit shares UI early-close/holiday calendar; absent, empty, wrong-date Yahoo bars use own close only');
