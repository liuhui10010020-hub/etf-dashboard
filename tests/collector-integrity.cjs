'use strict';
// Exercise collection failure modes without rewriting an immutable captured response.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/close-2026-12-15.json'),'utf8'));
const source=fs.readFileSync(path.join(root,'tools/collect-close.cjs'),'utf8');
class AuditDate extends Date {
  constructor(...args){super(...(args.length?args:[fixture.auditTime]));}
  static now(){return Date.parse(fixture.auditTime);}
}
function collect(options={}) {
  let saved=null;
  const rawAshares={...fixture.rawAshares};
  if(options.badOpen) {
    const fields=rawAshares['513390'].split('~');fields[5]='9.999';rawAshares['513390']=fields.join('~');
  }
  if(options.intraday) {
    const fields=rawAshares['513390'].split('~');fields[30]='20261215145900';rawAshares['513390']=fields.join('~');
  }
  if(options.halted || options.noVolume || options.lateClose) {
    const fields=rawAshares['513390'].split('~');
    if(options.halted) fields[40]='S';
    if(options.noVolume) fields[6]='0';
    if(options.lateClose) fields[30]='20261215153600';
    rawAshares['513390']=fields.join('~');
  }
  const rawUs=options.wrongUsSymbol?fixture.rawUsQQQM.replace('QQQM.OQ','QQQ.OQ'):fixture.rawUsQQQM;
  const tx=fixture.fixedTargets.map(code=>'v_'+(code==='QQQM'?'us':code==='513390'?'sh':'sz')+code+'="'+(code==='QQQM'?rawUs:rawAshares[code])+'";').join('\n');
  const sina=fixture.fixedTargets.filter(c=>c!=='QQQM').map(code=>{
    const quote=fixture.sinaCrossChecks[code],fields=Array(32).fill('');
    fields[1]=quote.open;fields[2]=quote.previousClose;fields[3]=quote.close;
    fields[4]=quote.high;fields[5]=quote.low;fields[30]=quote.date;
    return 'var hq_str_'+(code==='513390'?'sh':'sz')+code+'="'+fields.join(',')+'";';
  }).join('\n');
  const fetch=(_command,args)=>{
    const url=args.at(-1);
    if(url.includes('qt.gtimg.cn/q='))return Buffer.from(tx);
    if(url.includes('hq.sinajs.cn')) {
      if(options.noSina)throw Error('independent quote provider unavailable');
      return Buffer.from(sina);
    }
    if(url.includes('/fqkline/')) {
      if(!options.dailyAvailable)throw Error('HTTP 501');
      assert(new URL(url).searchParams.get('param').endsWith(',day,,,5,'),'raw daily request must not use adjusted prices');
      const symbol=new URL(url).searchParams.get('param').split(',')[0],q=fixture.quotes.find(q=>symbol.endsWith(q.code));
      const key=options.adjustedOnly?'qfqday':'day';
      return Buffer.from(JSON.stringify({data:{[symbol]:{[key]:[[q.quoteTime.slice(0,10),q.open,q.price,q.high,q.low]]}}}));
    }
    if(url.includes('/f10/lsjz')) {
      const code=new URL(url).searchParams.get('fundCode');
      return Buffer.from(JSON.stringify({Data:{LSJZList:fixture.navResponses[code].map(q=>({FSRQ:q.date,DWJZ:q.nav}))}}));
    }
    if(url.includes('/chart/QQQM')) {
      if(options.yahooData) return Buffer.from(JSON.stringify({chart:{result:[options.yahooData]}}));
      throw Error('HTTP 429');
    }
    throw Error('Unexpected URL: '+url);
  };
  const fakeFs={...fs,writeFileSync:(_target,value,writeOptions)=>{
    assert.equal(writeOptions?.flag,'wx','captured responses must never be overwritten');
    if(options.fixtureExists)throw Object.assign(Error('Existing captured response'),{code:'EEXIST'});
    saved=JSON.parse(value);
  }};
  const ctx={Date:AuditDate,Intl,Map,Set,Buffer,TextDecoder:class {decode(b){return b.toString('utf8');}},
    console:{log(){}},__dirname:path.join(root,'tools'),
    require:name=>name==='node:fs'?fakeFs:name==='node:child_process'?{execFileSync:fetch}:name==='./qqqm-audit.cjs'?require('../tools/qqqm-audit.cjs'):require(name)};
  vm.runInNewContext(source,ctx,{filename:'collect-close.cjs'});
  return saved;
}
const degraded=collect();
assert.deepEqual(degraded.fixedTargets,fixture.fixedTargets);
assert.deepEqual(degraded.quotes,fixture.quotes);
assert.deepEqual(degraded.publishedNav,fixture.publishedNav);
assert.deepEqual(degraded.expectedHistory,fixture.expectedHistory);
for(const code of fixture.fixedTargets.filter(c=>c!=='QQQM')) {
  assert.equal(degraded.tencentDailyCrossChecks[code].status,'unavailable');
  assert.match(degraded.tencentDailyCrossChecks[code].error,/501/);
  assert.equal(degraded.sinaCrossChecks[code].close,fixture.quotes.find(q=>q.code===code).price);
}
assert.equal(degraded.qqqmHistoryAudit.symbol,'QQQM');
assert.equal(degraded.qqqmHistoryAudit.close,260.22);
assert.match(degraded.qqqmHistoryAudit.yahooError,/429/);
const healthy=collect({dailyAvailable:true});
for(const code of fixture.fixedTargets.filter(c=>c!=='QQQM'))assert(Array.isArray(healthy.tencentDailyCrossChecks[code]));
const adjusted=collect({dailyAvailable:true,adjustedOnly:true});
for(const code of fixture.fixedTargets.filter(c=>c!=='QQQM')) {
  assert.equal(adjusted.tencentDailyCrossChecks[code].status,'unavailable');
  assert.match(adjusted.tencentDailyCrossChecks[code].error,/No unadjusted daily rows/);
}
assert.throws(()=>collect({fixtureExists:true}),{code:'EEXIST'});
assert.throws(()=>collect({noSina:true}),/independent quote provider unavailable/);
assert.throws(()=>collect({badOpen:true}),/OHLC mismatch 513390 open/);
assert.throws(()=>collect({intraday:true}),/Date mismatch 513390/);
assert.throws(()=>collect({halted:true}),/Suspended\/no-trade response/);
assert.throws(()=>collect({noVolume:true}),/Suspended\/no-trade response/);
assert.throws(()=>collect({lateClose:true}),/Outside closing IOPV window/);
assert.throws(()=>collect({wrongUsSymbol:true}),/QQQM own completed regular close required/);
console.log('PASS: collector keeps Sina independent checks mandatory, tolerates explicitly recorded optional daily failures, rejects mismatched OHLC/intraday closes/proxy US symbols, preserves QQQM own close and actual Yahoo failure');

const own=fixture.quotes.find(q=>q.code==='QQQM');
const ownBar={meta:{symbol:'QQQM',currency:'USD'},timestamp:[Date.parse(own.quoteTime.replace(' ','T')+'-05:00')/1000],indicators:{quote:[{close:[null]}]}};
for(const yahooData of [ownBar,{...ownBar,timestamp:[]},{...ownBar,timestamp:undefined},{...ownBar,timestamp:[Date.parse('2026-12-11T21:00:00Z')/1000]}]){
 const result=collect({yahooData}).qqqmHistoryAudit;
 assert.equal(result.close,own.price);assert.match(result.yahooError,/unpublished/);assert.match(result.source,/qt\.gtimg/);
}
assert.throws(()=>collect({yahooData:{...ownBar,meta:{symbol:'QQQ',currency:'USD'}}}));
assert.throws(()=>collect({yahooData:{...ownBar,indicators:{quote:[{close:[own.price+1]}]}}}),/cross-check mismatch/);
console.log('PASS: full closing collector handles unpublished/empty/wrong-date Yahoo bars without a proxy and rejects wrong symbols or actual price conflicts');
