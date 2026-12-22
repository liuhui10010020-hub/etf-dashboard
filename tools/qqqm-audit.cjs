'use strict';
const assert=require('node:assert/strict');
const {isUsTradingDate,getSessionCloseMinutes}=require('../quote-integrity.js');
// Never turn a null/unpublished Yahoo bar into zero, or substitute another symbol.
module.exports=function auditQQQM(data,quote,{source,fallbackSource,error}={}){
 assert.equal(quote.code,'QQQM');
 assert(quote.price>0 && quote.volume>0);
 const stamp=String(quote.quoteTime||'');
 const date=stamp.slice(0,10),minute=Number(stamp.slice(11,13))*60+Number(stamp.slice(14,16));
 assert(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:[0-5]\d$/.test(stamp) &&
  isUsTradingDate(date) && minute===getSessionCloseMinutes(quote,date),
  'QQQM own completed regular close required');
 if(data){
  assert.equal(data.meta?.symbol,'QQQM');assert.equal(data.meta?.currency,'USD');
  const timestamps=Array.isArray(data.timestamp)?data.timestamp:[];
  const i=timestamps.length-1,close=data.indicators?.quote?.[0]?.close?.[i];
  const timestamp=timestamps[i];
  const yahooDate=Number.isFinite(timestamp)?new Date(timestamp*1000).toLocaleDateString('en-CA',{timeZone:'America/New_York'}):'';
  if(Number.isFinite(close)&&close>0&&yahooDate===date){
   assert(Math.abs(close-quote.price)<0.005,'QQQM history cross-check mismatch');
   return {source,symbol:'QQQM',currency:'USD',date,close};
  }
  error='Latest Yahoo bar is unpublished/null or not the required close date';
 }
 return {source:fallbackSource,symbol:'QQQM',currency:'USD',date,close:quote.price,yahooStatus:'unavailable; using QQQM own raw regular close, no proxy',yahooError:error||'Unavailable Yahoo response'};
};
