import {it,expect} from 'vitest';
import {chartCandles,HISTORY_SECONDS,loadMinutes} from '../src/components/price-history';
import {closedCandles} from '../src/backtest/patterns';
import {aggregate,type Candle} from '../src/components/candles';
const T=1_795_920_000,ms=T*1000; // On a 15-minute boundary.
const minute=(time:number,price=50):Candle=>({time,open:price,high:price+2,low:price-2,close:price+1});
/** One price a second for [from, to) seconds after T. */
const secs=(from:number,to:number,price=100)=>Array.from({length:to-from},(_,i)=>[(T+from+i)*1000,price] as [number,number]);
/** Coinbase's reply for one request: newest first, [time, low, high, open, close, volume], both ends included. */
function coinbase(opts:{fail?:(n:number)=>boolean}={}){
  const calls:{start:number;end:number}[]=[];
  const fetcher=(async(url:string|URL|Request)=>{const q=new URL(String(url)).searchParams,start=Number(q.get('start')),end=Number(q.get('end'));calls.push({start,end});
    if(opts.fail?.(calls.length))return new Response('slow down',{status:429});
    const rows:number[][]=[];for(let t=end;t>=start;t-=60)rows.push([t,48,52,50,51,1]);return Response.json(rows);}) as typeof fetch;
  return {calls,fetcher};
}
it('first loads the last 12 hours of finished minutes, at most 300 per request',async()=>{
  const {calls,fetcher}=coinbase(),got=await loadMinutes([],ms+30_000,undefined,fetcher);
  expect(got).toHaveLength(720);expect(got[0].time).toBe(T-HISTORY_SECONDS);expect(got.at(-1)).toEqual({time:T-60,open:50,high:52,low:48,close:51});
  expect(calls).toHaveLength(3);for(const c of calls)expect((c.end-c.start)/60+1).toBeLessThanOrEqual(300);
});
it('then asks only for the newest minutes, rereads the last few, and drops those over 12 hours old',async()=>{
  const first=await loadMinutes([],ms,undefined,coinbase().fetcher),{calls,fetcher}=coinbase();
  const wrong=first.map((c,i)=>i===first.length-1?{...c,close:999}:c),next=await loadMinutes(wrong,ms+300_000,undefined,fetcher);
  expect(calls).toEqual([{start:T-240,end:T+240}]);expect(next).toHaveLength(720);expect(next[0].time).toBe(T+300-HISTORY_SECONDS);
  expect(next.find(c=>c.time===T-60)!.close).toBe(51);
});
it('fails as a whole when any request fails, so a retry never leaves a hole',async()=>{
  await expect(loadMinutes([],ms,undefined,coinbase({fail:n=>n===2}).fetcher)).rejects.toThrow('HTTP 429');
});
it('ignores unfinished, malformed and impossible candles',async()=>{
  const rows=[[T,48,52,50,51,1],[T-60,48,52,50,51,1],[T-120,52,48,50,51,1],[T-180,48,52,60,51,1],[T-240,0,52,50,51,1],[T-241,48,52,50,51,1],['x',48,52,50,51,1],null];
  const got=await loadMinutes([minute(T-600)],ms+30_000,undefined,(async()=>Response.json(rows)) as typeof fetch);
  expect(got.map(c=>c.time)).toEqual([T-600,T-60]);
  await expect(loadMinutes([],ms,undefined,(async()=>Response.json({message:'no'})) as typeof fetch)).rejects.toThrow('unexpected reply');
});
it('shows history before the app started, then the app’s own prices',()=>{
  const c=chartCandles(secs(60,150),[minute(T-60),minute(T),minute(T+60)],60);
  expect(c.map(x=>[x.time,x.open])).toEqual([[T-60,50],[T,50],[T+60,100],[T+120,100]]);
});
it('uses Coinbase for a finished minute the app only partly recorded, and the app’s own until Coinbase has it',()=>{
  expect(chartCandles(secs(30,60),[minute(T)],60)).toEqual([minute(T)]);
  expect(chartCandles(secs(30,60),[],60)[0].open).toBe(100);
});
it('builds five-minute candles across the join',()=>{
  const c=chartCandles(secs(120,300,100),[minute(T,50),minute(T+60,60)],300);
  expect(c).toEqual([{time:T,open:50,high:100,low:48,close:100}]);
});
it('leaves 5s and 15s candles as the app’s own prices only, and changes nothing without history',()=>{
  const own=secs(0,400).map(([t,p],i)=>[t,p+i%7] as [number,number]);
  for(const tf of [5,15])expect(chartCandles(own,[minute(T-60)],tf)).toEqual(aggregate(own,tf));
  for(const tf of [60,300])expect(chartCandles(own,[],tf)).toEqual(aggregate(own,tf));
});
it('lets patterns read across the join, but never a minute neither source has in full',()=>{
  const now=ms+300_000;
  expect(closedCandles(secs(120,300),60,now,[minute(T),minute(T+60)]).map(c=>c.time)).toEqual([0,60,120,180,240].map(x=>T+x));
  expect(closedCandles(secs(90,300),60,now,[minute(T)]).map(c=>c.time)).toEqual([0,120,180,240].map(x=>T+x));
  expect(closedCandles(secs(120,300),300,now,[minute(T),minute(T+60)]).map(c=>c.time)).toEqual([T]);
  expect(closedCandles(secs(120,300),300,now,[minute(T)])).toEqual([]);
});
