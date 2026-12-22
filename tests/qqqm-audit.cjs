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
