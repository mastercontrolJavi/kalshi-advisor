import type {MarketRow,CandleRow,SpotRow} from './history';
import type {Candle} from '../components/candles';
import {quote,clusterCI} from './sim';
import {fee} from '../engine/model/fees';
import {windowOf,type SetupRecord} from './setups';
import {detectPatterns,type PatternCell,type PatternHit} from './patterns';
/** One-minute rows as five-minute candles; a block with a missing minute is left out. */
export function fiveMinute(rows:SpotRow[]):Candle[]{
  const out:Candle[]=[];
  for(let i=0;i+4<rows.length;){
    const first=rows[i];if(first.ts%300!==0||rows[i+4].ts!==first.ts+240){i++;continue;}
    const five=rows.slice(i,i+5);out.push({time:first.ts,open:first.open,high:Math.max(...five.map(r=>r.high)),low:Math.min(...five.map(r=>r.low)),close:five[4].close});i+=5;
  }
  return out;
}
/**
 * How following each pattern paid on past rounds, per candle length and time left (same windows as setupStats): at the
 * first confirmation in the round and window, buy the pattern's side (bullish YES, bearish NO) at Kalshi's closing ask
 * of that minute, hold to settlement, after the taker fee. Both directions are pooled. One trade per round per cell, so
 * the 95% ranges are honest. `found` = only rounds opening from here on count as a check on new data (`after`).
 */
export function patternStats(markets:MarketRow[],candles:Map<string,CandleRow[]>,spot:SpotRow[],found:number):PatternCell[]{
  type Trade={t:number;pnl:number;win:boolean;price:number};
  const ms=markets.filter(m=>m.result==='yes'||m.result==='no').sort((a,b)=>a.open_ts-b.open_ts);
  const at=new Map<number,{tf:number;hit:PatternHit}[]>(),cells=new Map<string,Omit<PatternCell,'record'>&{trades:Trade[]}>();
  const minutes:Candle[]=spot.map(r=>({time:r.ts,open:r.open,high:r.high,low:r.low,close:r.close}));
  for(const [tf,series] of [[60,minutes],[300,fiveMinute(spot)]] as const)for(const hit of detectPatterns(series,tf)){const l=at.get(hit.confirmed);if(l)l.push({tf,hit});else at.set(hit.confirmed,[{tf,hit}]);}
  for(const m of ms){
    const quotes=new Map((candles.get(m.ticker)??[]).map(c=>[c.ts,c])),seen=new Set<string>();
    for(let ts=m.open_ts;ts<m.close_ts;ts+=60){
      const window=windowOf(m.close_ts-ts),hits=at.get(ts),c=quotes.get(ts);if(!window||!hits||!c)continue;
      const q=quote(c);if(q.bid===null||q.ask===null)continue;
      for(const {tf,hit} of hits){
        const key=`${tf}|${hit.kind}|${window}`;if(seen.has(key))continue;seen.add(key);
        const price=hit.dir===1?q.ask:1-q.bid;if(price<=.01||price>=.99)continue;
        const win=(hit.dir===1)===(m.result==='yes'),cell=cells.get(key)??{tf,kind:hit.kind,window,trades:[]};cells.set(key,cell);
        cell.trades.push({t:m.open_ts,pnl:(win?1:0)-price-fee(price),win,price});
      }
    }
  }
  const mid=(rounds:MarketRow[])=>rounds.length?rounds[Math.floor(rounds.length/2)].open_ts:0,split=mid(ms),splitAfter=mid(ms.filter(m=>m.open_ts>=found));
  const base=(xs:Trade[],half:number):Omit<SetupRecord,'after'>|null=>{
    if(xs.length<2)return null;const avg=(a:Trade[],f:(x:Trade)=>number)=>a.length?a.reduce((s,x)=>s+f(x),0)/a.length:0,pnl=(x:Trade)=>x.pnl;
    return {n:xs.length,mean:avg(xs,pnl),ci:clusterCI(xs.map(x=>({sum:x.pnl,n:1}))),early:avg(xs.filter(x=>x.t<half),pnl),late:avg(xs.filter(x=>x.t>=half),pnl),
      win:avg(xs,x=>x.win?1:0),paid:avg(xs,x=>x.price)};
  };
  return [...cells.values()].flatMap(({trades,...cell})=>{const all=base(trades,split);return all?[{...cell,record:{...all,after:base(trades.filter(x=>x.t>=found),splitAfter)}}]:[];});
}
