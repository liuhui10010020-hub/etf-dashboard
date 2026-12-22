'use strict';
const assert=require('node:assert/strict');
// Never turn a null/unpublished Yahoo bar into zero, or substitute another symbol.
module.exports=function auditQQQM(data,quote,{source,fallbackSource,error}={}){
 assert.equal(quote.code,'QQQM');
 assert(quote.price>0 && quote.volume>0);
 assert(/^\d{4}-\d{2}-\d{2} 16:00:/.test(quote.quoteTime),'QQQM own completed regular close required');
 const date=quote.quoteTime.slice(0,10);
 if(data){
  assert.equal(data.meta.symbol,'QQQM');assert.equal(data.meta.currency,'USD');
  const i=data.timestamp.length-1,close=data.indicators.quote[0].close[i];
  const yahooDate=new Date(data.timestamp[i]*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'});
  if(Number.isFinite(close)&&close>0&&yahooDate===date){
   assert(Math.abs(close-quote.price)<0.005,'QQQM history cross-check mismatch');
   return {source,symbol:'QQQM',currency:'USD',date,close};
  }
  error='Latest Yahoo bar is unpublished/null or not the required close date';
 }
 return {source:fallbackSource,symbol:'QQQM',currency:'USD',date,close:quote.price,yahooStatus:'unavailable; using QQQM own raw regular close, no proxy',yahooError:error||'Unavailable Yahoo response'};
};
