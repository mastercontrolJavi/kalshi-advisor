import type {IChartApi,ISeriesApi,ISeriesPrimitive,IPrimitivePaneRenderer,IPrimitivePaneView,UTCTimestamp} from 'lightweight-charts';
import type {PatternHit} from '@/backtest/patterns';
import {chartColors as k} from './probability-chart';

/** Draws the chart shapes' lines (tops, necklines, triangle and range edges) over the candles; the latest is the strongest. */
export class PatternDrawing implements ISeriesPrimitive {
  private hits:PatternHit[]=[];private redraw:(()=>void)|null=null;
  private renderer:IPrimitivePaneRenderer={draw:target=>target.useMediaCoordinateSpace(({context:ctx})=>{
    ctx.save();ctx.lineWidth=2;ctx.lineJoin='round';
    for(const [n,hit] of this.hits.entries()){
      ctx.strokeStyle=hit.dir===1?k.yes:k.no;ctx.globalAlpha=n===this.hits.length-1?.95:.45;
      for(const line of hit.lines){
        const points=line.map(([t,p])=>({x:this.chart.timeScale().timeToCoordinate(t as UTCTimestamp),y:this.series.priceToCoordinate(p)}));
        // A point can drop off the chart when old candles leave the two-hour window: skip that line, never draw it bent.
        if(points.some(p=>p.x===null||p.y===null))continue;
        ctx.beginPath();for(const [i,p] of points.entries())if(i)ctx.lineTo(p.x!,p.y!);else ctx.moveTo(p.x!,p.y!);ctx.stroke();
      }
    }
    ctx.restore();
  })};
  private views:IPrimitivePaneView[]=[{zOrder:()=>'top',renderer:()=>this.renderer}];
  constructor(private chart:IChartApi,private series:ISeriesApi<'Candlestick'>){}
  attached({requestUpdate}:Parameters<NonNullable<ISeriesPrimitive['attached']>>[0]){this.redraw=requestUpdate;}
  detached(){this.redraw=null;}
  paneViews(){return this.views;}
  setData(hits:PatternHit[]){this.hits=hits;this.redraw?.();}
}
