/**
 * Bitcoin prices from before the app started (2026-11-28, DECISIONS 89). The engine keeps only the last 2 h that it recorded
 * itself, so after a break the chart had nothing to read a trend from. The browser fetches Coinbase's public one-minute
 * candles directly, so neither the engine nor the web server does any work for them. They are only drawn and read for
 * patterns: the model, signals and bot never see them. No DOM.
 */
import {aggregate,bucketOf,type Candle} from './candles';
/** How far back the 1m and 5m Bitcoin charts go. */
export const HISTORY_SECONDS=12*3600;
/** Share of a candle's seconds that need one of the app's own prices before that candle can be trusted. */
const COVERAGE=.8;
/** Coinbase's limit per request, and how many seconds of the newest minutes to reread in case they were still settling. */
const MAX_ROWS=300,REREAD=180;

/** Coinbase rows ([time, low, high, open, close, volume]) as candles, without unfinished or malformed ones. */
function parse(rows:unknown,now:number):Candle[]{
  if(!Array.isArray(rows))throw new Error('unexpected reply');
  return rows.flatMap((r):Candle[]=>{
    if(!Array.isArray(r)||r.length<5||!r.slice(0,5).every(Number.isFinite))return [];
    const [time,low,high,open,close]=r as number[];
    return time%60===0&&time+60<=now&&low>0&&low<=Math.min(open,close)&&high>=Math.max(open,close)?[{time,open,high,low,close}]:[];
  });
}
/** The last 12 hours of finished minutes: everything the first time, then only what is new since `held`. Throws, changing
 *  nothing, if any request fails, so the next try still starts from the same place and never leaves a hole. */
export async function loadMinutes(held:Candle[],nowMs:number,signal?:AbortSignal,fetcher:typeof fetch=fetch):Promise<Candle[]>{
  const now=nowMs/1000,end=bucketOf(nowMs,60)-60,since=end+60-HISTORY_SECONDS,last=held.at(-1)?.time,from=last===undefined?since:Math.max(since,last-REREAD);
  const ranges:[number,number][]=[];for(let start=from;start<=end;start+=MAX_ROWS*60)ranges.push([start,Math.min(end,start+(MAX_ROWS-1)*60)]);
  const parts=await Promise.all(ranges.map(async([start,stop])=>{
    const r=await fetcher(`https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60&start=${start}&end=${stop}`,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal});
    if(!r.ok)throw new Error(`HTTP ${r.status}`);return parse(await r.json(),now);}));
  const all=new Map<number,Candle>();for(const c of [...held,...parts.flat()])if(c.time>=since)all.set(c.time,c);
  return [...all.values()].sort((a,b)=>a.time-b.time);
}

/** Candles of the app's own prices with at least 80% of their seconds covered. */
export function coveredCandles(samples:[number,number][],tf:number):Candle[]{
  const seconds=new Map<number,Set<number>>();
  for(const [t,p] of samples){if(!Number.isFinite(t)||!Number.isFinite(p))continue;const b=bucketOf(t,tf),set=seconds.get(b);if(set)set.add(Math.floor(t/1000));else seconds.set(b,new Set([Math.floor(t/1000)]));}
  return aggregate(samples,tf).filter(c=>(seconds.get(c.time)?.size??0)>=COVERAGE*tf);
}
/** Groups one-minute candles (in time order) into longer ones; `whole` drops any with a missing minute. */
function rollUp(minutes:Candle[],tf:number,whole:boolean):Candle[]{
  const out:(Candle&{n:number})[]=[];
  for(const m of minutes){const time=Math.floor(m.time/tf)*tf,last=out.at(-1);
    if(last?.time===time){last.high=Math.max(last.high,m.high);last.low=Math.min(last.low,m.low);last.close=m.close;last.n++;}else out.push({...m,time,n:1});}
  return out.filter(c=>!whole||c.n===tf/60).map(({n:_n,...c})=>c);
}
/** One candle a minute; a later list wins where two have the same minute. */
const layer=(...lists:Candle[][])=>{const all=new Map<number,Candle>();for(const list of lists)for(const c of list)all.set(c.time,c);return [...all.values()].sort((a,b)=>a.time-b.time);};
/** Candles to draw. The app's own minute is used when it recorded at least 80% of it, then Coinbase's, then whatever the
 *  app has (such as the minute in progress). Coinbase has nothing shorter than a minute, so 5s and 15s stay the app's own. */
export function chartCandles(samples:[number,number][],history:Candle[],tf:number):Candle[]{
  if(!history.length||tf<60)return aggregate(samples,tf);
  return rollUp(layer(aggregate(samples,60),history,coveredCandles(samples,60)),tf,false);
}
/** Candles patterns can trust: well covered by the app's own prices, or complete once Coinbase fills the missing minutes. */
export function trustedCandles(samples:[number,number][],history:Candle[],tf:number):Candle[]{
  const own=coveredCandles(samples,tf);
  return history.length&&tf>=60?layer(rollUp(layer(history,coveredCandles(samples,60)),tf,true),own):own;
}
