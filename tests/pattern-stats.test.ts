import {it,expect} from 'vitest';
import {fiveMinute,patternStats} from '../src/backtest/pattern-stats';
import {describePattern,PATTERNS_FOUND,type PatternCell,type PatternHit} from '../src/backtest/patterns';
import type {CandleRow,MarketRow,SpotRow} from '../src/backtest/history';
import {fee} from '../src/engine/model/fees';
const BASE=900*2_000_000;
/** One round whose only range breakout (up, or down) is confirmed `left` seconds before the close. */
function round(n:number,{up=true,left=600,result='yes',bid=.4,ask=.44,base=BASE}={}){
  const open=base+n*7200,close=open+900,at=close-left,ticker=`R${base}-${n}`,spot:SpotRow[]=[];
  let prev=100;for(let i=0;i<60;i++){const end=i===59?(up?102:98):i%2?100:100.5,ts=at-60*(60-i);spot.push({ts,open:prev,high:Math.max(prev,end)+.2,low:Math.min(prev,end)-.2,close:end,volume:1});prev=end;}
  const q=(ts:number,b:number,a:number):CandleRow=>({ticker,ts,bid:b,ask:a,bid_lo:null,bid_hi:null,ask_lo:null,ask_hi:null,price:null,volume:null});
  // Quotes either side of the confirmation are different on purpose: using the wrong minute changes the result.
  const quotes=[q(at-60,.1,.12),q(at,bid,ask),q(at+60,.8,.82)];
  const market:MarketRow={ticker,series:'KXBTC15M',event:null,open_ts:open,close_ts:close,strike:100,result,settle:null,volume:null,source:'live',candles:3};
  return {market,quotes,spot};
}
const run=(rounds:ReturnType<typeof round>[],found=Infinity)=>patternStats(rounds.map(r=>r.market),new Map(rounds.map(r=>[r.market.ticker,r.quotes])),rounds.flatMap(r=>r.spot),found);
const breakout=(cells:PatternCell[],window='10–5')=>cells.find(c=>c.tf===60&&c.kind==='breakout'&&c.window===window)?.record;
it('buys a bullish pattern at the ask when it is confirmed, and charges the fee',()=>{
  const r=breakout(run([round(0),round(1,{result:'no'})]))!;
  expect(r).toMatchObject({n:2,win:.5});expect(r.paid).toBeCloseTo(.44,10);expect(r.mean).toBeCloseTo(.5-.44-fee(.44),10);
});
it('buys NO at 1 − the YES bid for a bearish pattern',()=>{
  const r=breakout(run([round(0,{up:false,result:'no'}),round(1,{up:false,result:'no'})]))!;
  expect(r.win).toBe(1);expect(r.paid).toBeCloseTo(.6,10);expect(r.mean).toBeCloseTo(1-.6-fee(.6),10);
});
it('files the trade under the time left at confirmation, and skips the last two minutes',()=>{
  const cells=run([round(0,{left:180}),round(1,{left:180}),round(2,{left:60}),round(3,{left:60})]);
  expect(breakout(cells,'5–2')!.n).toBe(2);expect(breakout(cells)).toBeUndefined();
});
it('takes one trade per round in a cell, the first one',()=>{
  const twice=(n:number)=>{const a=round(n,{left:600}),b=round(n,{left:300,up:false});
    // A second breakout four minutes later, down, in the same round and the same window.
    const tail=b.spot.slice(-5).map((s,i)=>i===4?s:{...s,open:102,high:102.2,low:101.8,close:102});tail[4]={...tail[4],open:102,high:102.2,low:90,close:90.2};
    return {market:a.market,quotes:[...a.quotes.filter(q=>q.ts<=a.market.close_ts-600),...b.quotes.filter(q=>q.ts>=a.market.close_ts-300)],spot:[...a.spot,...tail]};};
  const r=breakout(run([twice(0),twice(1)]))!;expect(r.n).toBe(2);expect(r.paid).toBeCloseTo(.44,10);expect(r.win).toBe(1);
});
it('judges rounds from the study date on separately',()=>{
  const r=breakout(run([round(0),round(1),round(2,{result:'no'}),round(3,{result:'no'})],BASE+2*7200))!;
  expect(r.n).toBe(4);expect(r.after).toMatchObject({n:2,win:0});expect(breakout(run([round(0),round(1)]))!.after).toBeNull();
});
it('skips a round with no quote at the confirmation',()=>{
  const a=round(0),b=round(1),c=round(2);c.quotes=c.quotes.filter(q=>q.ts!==c.market.close_ts-600);expect(breakout(run([a,b,c]))!.n).toBe(2);
});
it('builds five-minute candles only from five full minutes',()=>{
  const row=(ts:number,open:number,high:number,low:number,close:number):SpotRow=>({ts,open,high,low,close,volume:1});
  const rows=[row(0,1,5,1,2),row(60,2,3,2,3),row(120,3,9,3,4),row(180,4,4,0,1),row(240,1,2,1,2),row(300,2,2,2,2),row(420,2,2,2,2)];
  expect(fiveMinute(rows)).toEqual([{time:0,open:1,high:9,low:0,close:2}]);
});
const hit=(left:number,dir:1|-1=1):PatternHit=>({kind:'double',dir,time:BASE+900-left-60,confirmed:BASE+900-left,lines:[]});
const rec=(over:Partial<PatternCell['record']>={}):PatternCell['record']=>({n:500,mean:.03,ci:[.01,.05],early:.03,late:.03,win:.6,paid:.55,after:null,...over});
const cell=(record:PatternCell['record']):PatternCell[]=>[{tf:60,kind:'double',window:'10–5',record}];
it('shows the record for the same candle length and time left',()=>{
  const d=describePattern(hit(600,-1),60,cell(rec({mean:-.02,ci:[-.04,-.01],win:.7,paid:.71})));
  expect(d.title).toBe('Double top');expect(d.line).toContain('10–5 min left');expect(d.line).toContain('won 70% at 71¢');expect(d.line).toContain('loses money');expect(d.tone).toBe('warn');
});
it('says so when there is no record, rather than showing zeros',()=>{
  for(const [h,tf] of [[hit(600),300],[hit(800),60]] as const){const d=describePattern(h,tf,cell(rec()));expect(d.line).toContain('no past rounds yet');expect(d.line).not.toContain('%');expect(d.tone).toBe('neutral');}
  expect(describePattern(hit(60),60,cell(rec())).line).toBe('No past record for this much time left.');
});
it('is proven only when rounds after the study clear the bar too',()=>{
  const early=describePattern(hit(600),60,cell(rec()));expect(early.tone).toBe('neutral');expect(early.line).toContain('unconfirmed: since it was found on Nov 28 it has not been checked on new rounds yet');
  const {after:_,...again}=rec();expect(describePattern(hit(600),60,cell(rec({after:again}))).tone).toBe('yes');
  expect(new Date(PATTERNS_FOUND*1000).toISOString()).toBe('2026-11-29T08:00:00.000Z');
});
