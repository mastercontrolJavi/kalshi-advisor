/**
 * Candlestick and chart patterns (2026-11-28, DECISIONS 88). The price chart and the offline study
 * (scripts/chart-pattern-study.ts) both run these rules, so the record shown is for the pattern drawn.
 * Every rule reads only candles up to the one that confirms it, and none reads across a missing candle. Each is written
 * once, for the bullish case; the bearish case is the same rule on negated prices. No Node imports: the chart uses it.
 */
import {aggregate,bucketOf,type Candle} from '../components/candles';
import {loses,proven,recordText,windowOf,type SetupRecord,type SetupWindow} from './setups';
export type PatternKind='engulfing'|'hammer'|'star'|'soldiers'|'double'|'shoulders'|'triangle'|'flag'|'breakout';
/** time = the confirming candle's start and confirmed = its end (s). lines = [time, price] polylines to draw (chart shapes only). */
export interface PatternHit {kind:PatternKind;dir:1|-1;time:number;confirmed:number;lines:[number,number][][]}
/** How following one pattern paid (pattern-stats.ts): bullish buys YES, bearish buys NO. tf = candle length in seconds. */
export interface PatternCell {tf:number;kind:PatternKind;window:SetupWindow;record:SetupRecord}
/** The end of the study day (Pacific). A pattern is proven only once rounds opening after this clear the same bar too. */
export const PATTERNS_FOUND=Date.UTC(2026,10,29,8)/1000;
const CANDLESTICKS:PatternKind[]=['engulfing','hammer','star','soldiers'],SHAPES:PatternKind[]=['double','shoulders','triangle','flag','breakout'];
/** Two hours of history is 120 one-minute candles but only 24 five-minute ones: too few for the chart shapes. */
export const kindsFor=(tf:number):PatternKind[]=>tf===60?[...CANDLESTICKS,...SHAPES]:tf===300?[...CANDLESTICKS]:[];
export const isShape=(k:PatternKind)=>SHAPES.includes(k);
const NAMES:Record<PatternKind,[bull:string,bear:string]>={engulfing:['Bullish engulfing','Bearish engulfing'],hammer:['Hammer','Shooting star'],star:['Morning star','Evening star'],
  soldiers:['Three white soldiers','Three black crows'],double:['Double bottom','Double top'],shoulders:['Inverse head and shoulders','Head and shoulders'],
  triangle:['Triangle breakout','Triangle breakdown'],flag:['Bull flag','Bear flag'],breakout:['Range breakout','Range breakdown']};
export const patternName=(kind:PatternKind,dir:1|-1)=>NAMES[kind][dir===1?0:1];

/** ATR = the average high-to-low range of this many candles: the yardstick for "big" and "level" in every rule. */
const ATR=14;
/** Candles of unbroken history a chart shape needs, and how far back its swing points can be. */
const LOOK=45;
/** A chart shape that confirmed again within this many candles is the same move, not a new pattern. */
const QUIET=5;
/** Share of a candle's seconds that need a price before its shape can be trusted. */
const COVERAGE=.8;

/** Closed, well-covered candles from [ms, price] samples. The candle still forming and any with feed gaps are left out. */
export function closedCandles(samples:[number,number][],tf:number,nowMs:number):Candle[]{
  const seconds=new Map<number,Set<number>>();
  for(const [t,p] of samples){if(!Number.isFinite(t)||!Number.isFinite(p))continue;const b=bucketOf(t,tf),set=seconds.get(b);if(set)set.add(Math.floor(t/1000));else seconds.set(b,new Set([Math.floor(t/1000)]));}
  return aggregate(samples,tf).filter(c=>(c.time+tf)*1000<=nowMs&&(seconds.get(c.time)?.size??0)>=COVERAGE*tf);
}

type Lines=[number,number][][];
const body=(x:Candle)=>Math.abs(x.close-x.open),range=(x:Candle)=>x.high-x.low,up=(x:Candle)=>x.close>x.open,down=(x:Candle)=>x.close<x.open;
const atr=(c:Candle[],i:number)=>{let sum=0;for(let j=i-ATR+1;j<=i;j++)sum+=range(c[j]);return sum/ATR;};
/** The line through points (a, va) and (b, vb), read at x. */
const line=(a:number,va:number,b:number,vb:number)=>(x:number)=>va+(vb-va)*(x-a)/(b-a);
const argmax=(from:number,to:number,f:(j:number)=>number)=>{let best=from;for(let j=from+1;j<=to;j++)if(f(j)>f(best))best=j;return best;};
const every=(from:number,to:number,f:(j:number)=>boolean)=>{for(let j=from;j<=to;j++)if(!f(j))return false;return true;};

function candlestick(kind:PatternKind,c:Candle[],i:number,A:number):Lines|null{
  const x=c[i],prev=c[i-1],first=c[i-2],big=(k:Candle)=>body(k)>=.5*A;
  // The five-candle move into the pattern: a bullish reversal only means something after a fall.
  const fell=(end:number)=>c[end].close<c[end-5].close;
  let ok=false;
  if(kind==='engulfing')ok=down(prev)&&up(x)&&big(x)&&body(x)>body(prev)&&x.open<=prev.close&&x.close>=prev.open&&fell(i-1);
  else if(kind==='hammer'){const above=x.high-Math.max(x.open,x.close),below=Math.min(x.open,x.close)-x.low;
    ok=range(x)>=.8*A&&body(x)>0&&below>=2*body(x)&&above<=.25*range(x)&&fell(i-1);}
  else if(kind==='star')ok=down(first)&&big(first)&&body(prev)<=.3*body(first)&&up(x)&&x.close>=(first.open+first.close)/2&&fell(i-2);
  else if(kind==='soldiers')ok=[first,prev,x].every(k=>up(k)&&big(k));
  return ok?[]:null;
}

/** Swing highs and lows in the lookback, latest first. A swing needs two candles on each side, so it is known two candles later. */
function swings(c:Candle[],i:number){
  const highs:number[]=[],lows:number[]=[];
  for(let p=i-2;p>=i-LOOK+2;p--){
    if(c[p].high>c[p-1].high&&c[p].high>c[p-2].high&&c[p].high>=c[p+1].high&&c[p].high>=c[p+2].high)highs.push(p);
    if(c[p].low<c[p-1].low&&c[p].low<c[p-2].low&&c[p].low<=c[p+1].low&&c[p].low<=c[p+2].low)lows.push(p);
  }
  return {highs,lows};
}

function shape(kind:PatternKind,c:Candle[],i:number,A:number,{highs,lows}:ReturnType<typeof swings>):Lines|null{
  const x=c[i],t=(j:number)=>c[j].time,high=(j:number)=>c[j].high,low=(j:number)=>c[j].low,close=(j:number)=>c[j].close;
  /** Price came down into the pattern from at least this level, so there is a fall to reverse. */
  const fellFrom=(start:number,level:number)=>!every(Math.max(i-LOOK,start-10),start-1,j=>high(j)<level);
  if(kind==='double'){
    const [b,a]=lows;if(a===undefined||b-a<5||Math.abs(low(a)-low(b))>.5*A)return null;
    const n=argmax(a,b,high),neck=high(n);
    if(neck-Math.max(low(a),low(b))<A||!fellFrom(a,neck)||x.close<=neck)return null;
    if(!every(b+1,i-1,j=>close(j)<=neck)||!every(b+1,i,j=>low(j)>=Math.min(low(a),low(b))-.5*A))return null;
    return [[[t(a),low(a)],[t(n),neck],[t(b),low(b)]],[[t(n),neck],[t(i),neck]]];
  }
  if(kind==='shoulders'){
    const [right,head,left]=lows;if(left===undefined||right-head<3||head-left<3)return null;
    if(low(head)>Math.min(low(left),low(right))-.5*A||Math.abs(low(left)-low(right))>A)return null;
    const n1=argmax(left,head,high),n2=argmax(head,right,high);if(n1===n2)return null;
    const neck=line(n1,high(n1),n2,high(n2));
    if(neck(head)-low(head)<1.5*A||!fellFrom(left,high(n1))||x.close<=neck(i)||!every(right+1,i-1,j=>close(j)<=neck(j)))return null;
    return [[[t(left),low(left)],[t(n1),high(n1)],[t(head),low(head)],[t(n2),high(n2)],[t(right),low(right)]],[[t(n1),high(n1)],[t(i),neck(i)]]];
  }
  if(kind==='triangle'){
    const [h2,h1]=highs,[l2,l1]=lows;if(h1===undefined||l1===undefined)return null;
    if(high(h2)>high(h1)+.25*A||low(l2)<low(l1)-.25*A)return null;
    const top=line(h1,high(h1),h2,high(h2)),bottom=line(l1,low(l1),l2,low(l2)),start=Math.max(h1,l1),wide=top(start)-bottom(start),narrow=top(i)-bottom(i);
    if(i-start<10||wide<2*A||narrow<=0||narrow>.75*wide||x.close<=top(i))return null;
    if(!every(Math.max(h2,l2)+1,i-1,j=>close(j)<=top(j)&&close(j)>=bottom(j)))return null;
    return [[[t(h1),high(h1)],[t(i),top(i)]],[[t(l1),low(l1)],[t(i),bottom(i)]]];
  }
  if(kind==='flag'){
    // A seven-candle run of 3+ ATR (measured before it), then 4–12 candles that give back at most half, then a close above them.
    for(let m=4;m<=12;m++){
      const end=i-1-m,start=end-6,rise=close(end)-c[start].open;
      if(rise<3*atr(c,start-1)||argmax(start,end,high)!==end||close(i-1)>close(end))continue;
      const top=high(argmax(end+1,i-1,high)),floor=low(argmax(end+1,i-1,j=>-low(j)));
      if(top>high(end)||floor<close(end)-.5*rise||x.close<=top)continue;
      return [[[t(start),c[start].open],[t(end),close(end)]],[[t(end+1),top],[t(i),top]],[[t(end+1),floor],[t(i),floor]]];
    }
    return null;
  }
  if(kind==='breakout'){
    const from=i-15,top=high(argmax(from,i-1,high)),floor=low(argmax(from,i-1,j=>-low(j)));
    return top-floor<=4*A&&x.close>top?[[[t(from),top],[t(i),top]],[[t(from),floor],[t(i),floor]]]:null;
  }
  return null;
}

/** Every pattern confirmed by each candle, oldest first. `candles` must be closed (closedCandles) and in time order. */
export function detectPatterns(candles:Candle[],tf:number):PatternHit[]{
  const kinds=kindsFor(tf),out:PatternHit[]=[];if(!kinds.length)return out;
  const sides:[1|-1,Candle[]][]=[[1,candles],[-1,candles.map(c=>({time:c.time,open:-c.open,high:-c.low,low:-c.high,close:-c.close}))]];
  const lastShape=new Map<string,number>();
  let run=0;
  for(let i=0;i<candles.length;i++){
    run=i>0&&candles[i].time-candles[i-1].time===tf?run+1:0;
    if(run<ATR-1)continue;
    const A=atr(candles,i);if(!(A>0))continue;
    for(const [dir,c] of sides){
      const pivots=run>=LOOK&&kinds.some(isShape)?swings(c,i):null;
      for(const kind of kinds){
        const found=isShape(kind)?pivots&&shape(kind,c,i,A,pivots):candlestick(kind,c,i,A);if(!found)continue;
        if(isShape(kind)){const key=kind+dir,last=lastShape.get(key);lastShape.set(key,i);if(last!==undefined&&i-last<=QUIET)continue;}
        out.push({kind,dir,time:c[i].time,confirmed:c[i].time+tf,lines:found.map(l=>l.map(([t,p]):[number,number]=>[t,p*dir]))});
      }
    }
  }
  return out;
}

/** Patterns already on screen plus newly found ones, in time order. A history refresh can shift a candle's high or low by a
 *  few cents, so a borderline pattern might stop matching; once shown it stays until it is older than `since` (s). */
export function keepShown(shown:PatternHit[],found:PatternHit[],since:number):PatternHit[]{
  const all=new Map<string,PatternHit>();for(const h of [...found,...shown])if(h.time>=since)all.set(`${h.kind}:${h.dir}:${h.time}`,h);
  return [...all.values()].sort((a,b)=>a.time-b.time);
}

/** A name is about this many candles wide on the chart. */
const NAME_WIDTH=12;
/** Which patterns can show their name, newest first: none may cover a fill's label or a newer name on the same side of the
 *  candles (bullish names and buys sit below). Labels on the very same candle are stacked by the chart, so those can stay. */
export function namesToShow(candidates:PatternHit[],fills:{time:number;below:boolean}[],tf:number):Set<PatternHit>{
  const out=new Set<PatternHit>(),taken=[...fills];
  for(const h of [...candidates].sort((a,b)=>b.time-a.time)){
    const below=h.dir===1;if(taken.some(x=>x.below===below&&x.time!==h.time&&Math.abs(x.time-h.time)<=NAME_WIDTH*tf))continue;
    out.add(h);taken.push({time:h.time,below});
  }
  return out;
}

/** The name and past record to show for a pattern. Rounds close every 15 minutes on the quarter hour, so the
 *  confirmation time gives the time left; the record is for that window and the same candle length. */
export function describePattern(hit:PatternHit,tf:number,cells:PatternCell[]):{title:string;line:string;tone:'yes'|'warn'|'neutral'}{
  const title=patternName(hit.kind,hit.dir),window=windowOf(900-hit.confirmed%900);
  if(!window)return {title,line:'No past record for this much time left.',tone:'neutral'};
  const record=cells.find(x=>x.tf===tf&&x.kind===hit.kind&&x.window===window)?.record??null;
  return {title,line:recordText(record,`Past rounds, confirmed with ${window} min left (bullish and bearish together): following it`,'Nov 28'),
    tone:!record?'neutral':proven(record)?'yes':loses(record)?'warn':'neutral'};
}
