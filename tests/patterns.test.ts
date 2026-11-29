import {it,expect,describe} from 'vitest';
import {closedCandles,detectPatterns,kindsFor,keepShown,namesToShow,patternName,type PatternHit,type PatternKind} from '../src/backtest/patterns';
import type {Candle} from '../src/components/candles';
type Bar=[open:number,high:number,low:number,close:number];
const bars=(rows:Bar[],tf=60):Candle[]=>rows.map(([open,high,low,close],i)=>({time:i*tf,open,high,low,close}));
/** Each candle opens at the last close and has a 0.2 wick at both ends. */
const path=(closes:number[]):Bar[]=>closes.slice(1).map((close,i)=>[closes[i],Math.max(closes[i],close)+.2,Math.min(closes[i],close)-.2,close]);
/** Steps of 1 through the turning points, e.g. legs(1,3,2) = 1,2,3,2. */
const legs=(...turns:number[])=>{const out=[turns[0]];for(const t of turns.slice(1))while(out.at(-1)!==t)out.push(out.at(-1)!+Math.sign(t-out.at(-1)!));return out;};
const flat=(n:number)=>Array.from({length:n},(_,i)=>i%2?100.5:100);
const falling=path(legs(120,100));
const shapes:Record<PatternKind,Bar[]>={
  engulfing:[...falling,[100,100.2,99.3,99.5],[99.5,101.2,99.3,101]],
  hammer:[...falling,[100,100.4,98,100.3]],
  star:[...falling,[100,100.2,97.8,98],[98,98.3,97.7,98.1],[98.1,99.9,98,99.7]],
  soldiers:path([...flat(20),101.5,102.5,103.5]),
  double:path(legs(130,90,95,90,96)),
  shoulders:path(legs(130,90,94,86,94,90,95)),
  triangle:path(legs(90,110,100,108,103,108)),
  flag:path([...flat(40),102,104,106,108,110,112,114,113.5,113.8,113.2,113.5,112.9,113.2,115]),
  breakout:path([...flat(60),102]),
};
const mirror=(rows:Bar[]):Bar[]=>rows.map(([o,h,l,c])=>[200-o,200-l,200-h,200-c]);
/** Chart shapes need 45 candles of history; this quiet run-up is a separate price area so it cannot form part of the shape. */
const led=(kind:PatternKind,rows:Bar[]):Bar[]=>{if(!['double','shoulders','triangle'].includes(kind))return rows;const p=rows[0][0];return [...path(Array.from({length:41},(_,i)=>p+(i%2?.5:0))),...rows];};
describe.each(Object.keys(shapes) as PatternKind[])('%s',kind=>{
  const at=(rows:Bar[])=>{const c=bars(rows);return {last:c.at(-1)!.time,hits:detectPatterns(c,60).filter(h=>h.kind===kind)};};
  it('is found bullish on its last candle',()=>{const {last,hits}=at(led(kind,shapes[kind]));expect(hits).toContainEqual(expect.objectContaining({dir:1,time:last,confirmed:last+60}));});
  it('is found bearish on the mirrored prices, drawn at real prices',()=>{const {last,hits}=at(mirror(led(kind,shapes[kind])));const hit=hits.find(h=>h.dir===-1&&h.time===last);
    expect(hit).toBeDefined();for(const [,price] of hit!.lines.flat())expect(price).toBeGreaterThan(0);});
});
it('draws the double bottom through both lows and its neckline',()=>{
  const hit=detectPatterns(bars(led('double',shapes.double)),60).find(h=>h.kind==='double'&&h.dir===1)!;
  expect(hit.lines[0].map(p=>p[1])).toEqual([89.8,95.2,89.8]);expect(hit.lines[1].map(p=>p[1])).toEqual([95.2,95.2]);
});
/** A repeatable random walk (LCG), long enough to show many patterns. */
function walk(n:number,seed=7):Candle[]{let s=seed;const r=()=>(s=(s*48271)%2147483647)/2147483647-.5;let p=60000;
  return Array.from({length:n},(_,i)=>{const open=p,close=open+r()*60,high=Math.max(open,close)+(r()+.5)*20,low=Math.min(open,close)-(r()+.5)*20;p=close;return {time:i*60,open,high,low,close};});}
it('never uses a later candle: cutting the future off leaves earlier patterns unchanged',()=>{
  const c=walk(600),all=detectPatterns(c,60);expect(all.length).toBeGreaterThan(50);
  for(const n of [100,237,400,599])expect(detectPatterns(c.slice(0,n),60)).toEqual(all.filter(h=>h.time<c[n].time));
});
it('finds the same patterns in a two-hour window as in the full history the study reads',()=>{
  const c=walk(600),from=c[480+55].time;expect(detectPatterns(c,60).filter(h=>h.time>=from).length).toBeGreaterThan(5);
  expect(detectPatterns(c.slice(480),60).filter(h=>h.time>=from)).toEqual(detectPatterns(c,60).filter(h=>h.time>=from));
});
it('no pattern spans missing minutes',()=>{
  for(const kind of Object.keys(shapes) as PatternKind[]){const c=bars(led(kind,shapes[kind])),gapAt=c.length-2,broken=c.map((x,i)=>i>=gapAt?{...x,time:x.time+60}:x);
    expect(detectPatterns(broken,60).filter(h=>h.time>=broken[gapAt].time)).toEqual([]);}
});
it('a chart shape is not repeated within five candles',()=>{
  const hits=detectPatterns(bars(path([...flat(60),102,103,104,105])),60).filter(h=>h.kind==='breakout'&&h.dir===1);expect(hits).toHaveLength(1);
});
it('a perfectly flat market has no patterns',()=>{expect(detectPatterns(bars(Array.from({length:80},()=>[100,100,100,100] as Bar)),60)).toEqual([]);});
it('1m shows all nine, 5m only candlesticks, and other lengths nothing',()=>{
  expect(kindsFor(60)).toHaveLength(9);expect(kindsFor(300)).toEqual(['engulfing','hammer','star','soldiers']);expect(kindsFor(15)).toEqual([]);
  const five=walk(300).map((c,i)=>({...c,time:i*300})),kinds=new Set(detectPatterns(five,300).map(h=>h.kind));
  expect(kinds.size).toBeGreaterThan(0);for(const k of kinds)expect(kindsFor(300)).toContain(k);
  expect(detectPatterns(walk(300).map((c,i)=>({...c,time:i*15})),15)).toEqual([]);
});
it('uses only candles that have closed and have prices for at least 80% of their seconds',()=>{
  const secs=(from:number,to:number)=>Array.from({length:to-from},(_,i)=>[(from+i)*1000,100+i%3] as [number,number]);
  const s=[...secs(0,60),...secs(60,100),...secs(120,180),...secs(180,200)];
  expect(closedCandles(s,60,200_000).map(c=>c.time)).toEqual([0,120]);
  expect(closedCandles(s,60,179_999).map(c=>c.time)).toEqual([0]);
  // Four prices in one second are still one second of coverage.
  expect(closedCandles(Array.from({length:60},(_,i)=>[i*250,100] as [number,number]),60,60_000)).toEqual([]);
});
it('names each direction the way traders do',()=>{
  expect([patternName('hammer',1),patternName('hammer',-1),patternName('double',1),patternName('double',-1),patternName('shoulders',-1)]).toEqual(['Hammer','Shooting star','Double bottom','Double top','Head and shoulders']);
});
it('a pattern already shown stays after a refresh stops finding it, until it leaves the window',()=>{
  const hit=(time:number,kind:PatternKind='hammer'):PatternHit=>({kind,dir:1,time,confirmed:time+60,lines:[]});
  const shown=keepShown([],[hit(60),hit(300)],0);
  expect(keepShown(shown,[hit(300),hit(180,'star')],0)).toEqual([hit(60),hit(180,'star'),hit(300)]);
  expect(keepShown(shown,[],120)).toEqual([hit(300)]);
});
it('a name never covers a fill label or a newer name on the same side of the candles',()=>{
  const hit=(candle:number,dir:1|-1):PatternHit=>({kind:'triangle',dir,time:candle*60,confirmed:candle*60+60,lines:[]});
  const old=hit(10,1),near=hit(95,1),latest=hit(100,1),above=hit(98,-1);
  expect([...namesToShow([old,near,above,latest],[],60)]).toEqual([latest,above,old]);
  // A buy label sits below the candles: it hides the bullish name near it, not the bearish one above or one far away.
  expect([...namesToShow([old,above,latest],[{time:97*60,below:true}],60)]).toEqual([above,old]);
  // On the very same candle the chart stacks the labels, so both can stay.
  expect(namesToShow([latest],[{time:100*60,below:true}],60).has(latest)).toBe(true);
  // Zoomed out, the same name covers more candles.
  expect([...namesToShow([old,latest],[],60,100)]).toEqual([latest]);
});
