import {writeFileSync} from 'node:fs';
import {HistoryStore,SERIES15} from '../src/backtest/history';
import {clusterCI} from '../src/backtest/sim';
import {fiveMinute,patternStats} from '../src/backtest/pattern-stats';
import {detectPatterns,kindsFor,patternName,PATTERNS_FOUND} from '../src/backtest/patterns';
import {SETUP_WINDOWS,proven} from '../src/backtest/setups';
import type {Candle} from '../src/components/candles';
/**
 * Chart pattern study (2026-11-28, DECISIONS 88): the chart's own pattern rules on every recorded round. Offline: reads
 * data/history.db (refresh it with `npm run backtest`), writes src/backtest/pattern-record.json, which the chart imports
 * at build time. `npm run patterns:study`
 */
const store=new HistoryStore();
const markets=store.markets(SERIES15).filter(m=>m.result==='yes'||m.result==='no');
const spot=store.spot(markets[0].open_ts-4*3600,markets[markets.length-1].close_ts+3600);
const cells=patternStats(markets,store.allCandles(SERIES15),spot,PATTERNS_FOUND);
const day=(ts:number)=>new Date(ts*1000).toISOString().slice(0,10),c=(x:number)=>`${x>=0?'+':'−'}${Math.abs(x*100).toFixed(1)}¢`;

console.log(`BTC direction five minutes after each pattern, ${spot.length.toLocaleString()} one-minute candles (95% range by hour)`);
const minutes:Candle[]=spot.map(r=>({time:r.ts,open:r.open,high:r.high,low:r.low,close:r.close})),closeAt=new Map(minutes.map(x=>[x.time+60,x.close]));
for(const [tf,series] of [[60,minutes],[300,fiveMinute(spot)]] as const){
  const hits=detectPatterns(series,tf);
  for(const kind of kindsFor(tf)){
    const hours=new Map<number,{sum:number;n:number}>();
    for(const h of hits){if(h.kind!==kind)continue;const now=closeAt.get(h.confirmed),later=closeAt.get(h.confirmed+300);if(now===undefined||later===undefined||now===later)continue;
      const k=Math.floor(h.confirmed/3600),g=hours.get(k)??{sum:0,n:0};g.n++;if(Math.sign(later-now)===h.dir)g.sum++;hours.set(k,g);}
    const g=[...hours.values()],n=g.reduce((s,x)=>s+x.n,0),right=g.reduce((s,x)=>s+x.sum,0)/n,ci=clusterCI(g);
    console.log(`  ${tf/60}m ${`${patternName(kind,1)} / ${patternName(kind,-1)}`.padEnd(50)} n=${String(n).padStart(6)}  right ${(right*100).toFixed(1)}% [${(ci[0]*100).toFixed(1)} … ${(ci[1]*100).toFixed(1)}]`);
  }
}

console.log(`\nFollowing the pattern on Kalshi, ${markets.length.toLocaleString()} rounds, ${day(markets[0].open_ts)} to ${day(markets[markets.length-1].close_ts)}, held to settlement, after the fee`);
for(const tf of [60,300])for(const kind of kindsFor(tf))for(const {key} of SETUP_WINDOWS){
  const r=cells.find(x=>x.tf===tf&&x.kind===kind&&x.window===key)?.record;if(!r)continue;
  console.log(`  ${tf/60}m ${patternName(kind,1).padEnd(28)} ${key.padEnd(6)} n=${String(r.n).padStart(5)}  won ${(r.win*100).toFixed(1)}%  paid ${(r.paid*100).toFixed(1)}¢  ${c(r.mean)} [${c(r.ci[0])} … ${c(r.ci[1])}]  halves ${c(r.early)} / ${c(r.late)}${r.n>=100&&r.ci[0]>0?'  ABOVE ZERO':''}${proven(r)?'  PROVEN':''}`);
}
writeFileSync('src/backtest/pattern-record.json',JSON.stringify({from:markets[0].open_ts,to:markets[markets.length-1].close_ts,rounds:markets.length,cells},null,1)+'\n');
console.log(`\n${cells.length} cells written to src/backtest/pattern-record.json. Rebuild the app to show them.`);
