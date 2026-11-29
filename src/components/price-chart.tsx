'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {createChart,createSeriesMarkers,CandlestickSeries,LineSeries,LineStyle,LineType,type IChartApi,type ISeriesApi,type ISeriesMarkersPluginApi,type IPriceLine,type SeriesMarker,type UTCTimestamp,type Time} from 'lightweight-charts';
import {chartColors as k} from './probability-chart';
import {aggregate,addPrice,kPoints,bucketOf,mergeSamples,groupMarks,markText,type Candle,type Round,type ChartMark} from './candles';
import {cn} from '@/lib/utils';
import {usableMid} from '@/engine/quant/quote';
import {LocateFixed} from 'lucide-react';
import ShortTermForecast from './short-term-forecast';
import {priceProjection,type PricePrediction} from '@/engine/quant/price-forecast';
import {PriceProjectionBand} from './price-projection';
import {useFlash} from './motion';
import {closedCandles,describePattern,detectPatterns,isShape,keepShown,kindsFor,namesToShow,patternName,type PatternCell,type PatternHit} from '@/backtest/patterns';
import patternRecord from '@/backtest/pattern-record.json';
import {PatternDrawing} from './pattern-drawing';
import {chartCandles,loadMinutes} from './price-history';
import {readView,saveView,TFS,type View} from './chart-view';
/** Forecast vs Kalshi gap (cents) that colours the forecast line, and the 15-s forecast move that raises the alert. */
const GAP=2,FAST=3,WINDOW_MS=15000;
const rgba=(hex:string,a:number)=>`rgba(${parseInt(hex.slice(1,3),16)},${parseInt(hex.slice(3,5),16)},${parseInt(hex.slice(5,7),16)},${a})`;
const gapColor=(gap:number|null,a=1)=>rgba(gap!==null&&gap>=GAP?k.yes:gap!==null&&gap<=-GAP?k.no:k.info,a);
/** Roughly how wide a pattern's name is on the chart, in pixels. */
const NAME_PX=110;
/** How many of the latest chart shapes are drawn. Those and the latest pattern get a name where there is room; the rest keep a dot. */
const DRAWN=2;
// Candles shown at first. Kalshi YES: one round of 15-s candles fills the panel (2026-10-21, so each is about twice as wide).
// Bitcoin 1m opens on the last 6 h and 5m on the full 12 h (2026-11-28, user request: read the trend as soon as it loads).
const shownFor=(v:View,tf:number)=>v==='kalshi'?60:tf===60?360:tf===300?144:120;
const chip=(on:boolean)=>cn('inline-flex min-h-9 cursor-pointer items-center rounded-xl px-3 text-sm transition-colors',on?'bg-surface-2 text-fg':'text-muted hover:text-fg');
const ts=(t:number)=>t as UTCTimestamp;
const NO_HITS:PatternHit[]=[];
// Where storage is blocked, even touching localStorage throws, so it is only touched inside chart-view.ts's try blocks.
const store={getItem:(key:string)=>localStorage.getItem(key),setItem:(key:string,value:string)=>localStorage.setItem(key,value)};
const hhmm=(t:Time)=>new Date(Number(t)*1000).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
/**
 * Live candles: Bitcoin (the model's own 4-venue spot, with each round's opening price K as a dashed step line) or this
 * round's Kalshi YES price (with the quant forecast and the raw model as lines, which can be hidden). History comes from /api/engine/candles
 * (the last 2 h of 1-s prices) and is refreshed every minute; between those, every 4 Hz state update moves the last candle.
 * Bitcoin 1m and 5m go back 12 h: minutes the app did not record come from Coinbase (price-history.ts).
 */
/** A fill to mark on the candles (your real fills on the dashboard, paper fills on Paper trading). */
export type {ChartMark} from './candles';
export default function PriceChart({s,fresh=true,marks}:{s:any;fresh?:boolean;marks?:ChartMark[]}){
  const box=useRef<HTMLDivElement>(null),chart=useRef<IChartApi|null>(null),main=useRef<ISeriesApi<'Candlestick'>|null>(null),extra=useRef<ISeriesApi<'Line'>[]>([]);
  const samples=useRef<[number,number][]>([]),rounds=useRef<Round[]>([]),candles=useRef<Candle[]>([]),selection=useRef(''),lastUpdate=useRef(0),previousLoad=useRef(0);
  const projection=useRef<{lines:ISeriesApi<'Line'>[];band:PriceProjectionBand}|null>(null),markers=useRef<ISeriesMarkersPluginApi<Time>|null>(null),target=useRef<{series:ISeriesApi<'Candlestick'|'Line'>;line:IPriceLine}|null>(null),btcLine=useRef<ISeriesApi<'Line'>|null>(null),userMoved=useRef(false);
  // Last time on each overlay line. History times carry Kalshi's clock offset and the quant line includes seconds with no
  // two-sided book, so a live point can fall behind a line's end; lightweight-charts throws on that, so skip it instead.
  const ends=useRef(new WeakMap<ISeriesApi<'Line'>,number>());
  const extend=(l:ISeriesApi<'Line'>|undefined,time:number,value:number,color?:string)=>{if(!l||!Number.isFinite(value)||time<(ends.current.get(l)??-Infinity))return;l.update(color?{time:ts(time),value,color}:{time:ts(time),value});ends.current.set(l,time);};
  const drawing=useRef<{series:ISeriesApi<'Candlestick'>;lines:PatternDrawing}|null>(null),shown=useRef(new Map<number,PatternHit[]>());
  const [found,setFound]=useState<{tf:number;hits:PatternHit[]}>({tf:0,hits:[]});
  const minutes=useRef<Candle[]>([]),[olderError,setOlderError]=useState(''),[nameWidth,setNameWidth]=useState(12);
  const [horizon,setHorizon]=useState(60);
  // Read before the first draw (the chart only renders in the browser), so a saved Kalshi view never loads Coinbase first.
  const [saved]=useState(()=>readView(store)),[view,setView]=useState<View>(saved.view),[tf,setTf]=useState(saved.tf),[lines,setLines]=useState(saved.lines),[overlay,setOverlay]=useState(saved.btc),[patterns,setPatterns]=useState(saved.patterns),[loaded,setLoaded]=useState(0),[error,setError]=useState('');
  const save=(v:View,t:number,l:boolean,b=overlay,p=patterns)=>saveView(store,{view:v,tf:t,lines:l,btc:b,patterns:p});
  const choose=(v:View,t:number)=>{setView(v);setTf(t);save(v,t,lines);},toggleLines=()=>{setLines(!lines);save(view,tf,!lines);},toggleOverlay=()=>{setOverlay(!overlay);save(view,tf,lines,!overlay);},togglePatterns=()=>{setPatterns(!patterns);save(view,tf,lines,overlay,!patterns);};
  useEffect(()=>{const el=box.current;if(!el)return;
    const c=createChart(el,{autoSize:true,layout:{background:{color:'transparent'},textColor:k.axis,fontSize:11,fontFamily:'inherit'},grid:{vertLines:{visible:false},horzLines:{color:k.grid}},
      rightPriceScale:{borderVisible:false,scaleMargins:{top:.12,bottom:.08}},timeScale:{borderVisible:false,timeVisible:true,secondsVisible:true,rightOffset:3,tickMarkFormatter:hhmm},
      crosshair:{vertLine:{color:k.line,labelBackgroundColor:k.surface},horzLine:{color:k.line,labelBackgroundColor:k.surface}},localization:{timeFormatter:(t:Time)=>new Date(Number(t)*1000).toLocaleTimeString()}});
    // Once you scroll, zoom or drag the chart, it stops moving the view itself (2026-11-04: the 1-s forecast update re-centred
    // it and undid your zoom). Latest, or a new chart or candle length, follows the live candle again.
    const moved=()=>{userMoved.current=true;};for(const e of ['wheel','pointerdown','touchstart'] as const)el.addEventListener(e,moved,{capture:true,passive:true});
    // How many candles a pattern's name covers changes with the zoom; in steps of 4, so scrolling alone changes nothing.
    c.timeScale().subscribeVisibleLogicalRangeChange(r=>{const px=r&&r.to>r.from?c.timeScale().width()/(r.to-r.from):0;if(px>0)setNameWidth(Math.max(4,Math.ceil(NAME_PX/px/4)*4));});
    chart.current=c;return()=>{for(const e of ['wheel','pointerdown','touchstart'] as const)el.removeEventListener(e,moved,{capture:true});c.remove();chart.current=null;main.current=null;extra.current=[];btcLine.current=null;projection.current=null;};},[]);
  useEffect(()=>{let stop=false,pending:AbortController|null=null;const load=async()=>{if(pending)return;const controller=new AbortController();pending=controller;const timeout=setTimeout(()=>controller.abort(),10000);try{const r=await fetch('/api/engine/candles',{cache:'no-store',signal:controller.signal});if(!r.ok)throw new Error(`HTTP ${r.status}`);const d=await r.json();if(stop)return;samples.current=mergeSamples(d.samples??[],samples.current,Date.now()-7200000);rounds.current=d.rounds??[];setLoaded(n=>n+1);setError('');}catch(e){if(!stop)setError((e as Error).message);}finally{clearTimeout(timeout);pending=null;}};
    void load();const t=setInterval(()=>void load(),60000);return()=>{stop=true;clearInterval(t);pending?.abort();};},[]);
  // Only while a chart that uses it is on screen. After the first load each minute asks for just the newest few candles;
  // a failure keeps what is already loaded and is tried again a minute later.
  const goesBack=view==='btc'&&tf>=60;
  useEffect(()=>{if(!goesBack)return;let stop=false,pending:AbortController|null=null;const load=async()=>{if(pending)return;const controller=new AbortController();pending=controller;const timeout=setTimeout(()=>controller.abort(),10000);
    try{const had=minutes.current.at(-1)?.time,next=await loadMinutes(minutes.current,Date.now(),controller.signal);if(stop)return;minutes.current=next;setOlderError('');if(next.at(-1)?.time!==had)setLoaded(n=>n+1);}
    catch(e){if(!stop)setOlderError((e as Error).name==='AbortError'?'timed out':(e as Error).message);}finally{clearTimeout(timeout);pending=null;}};
    void load();const t=setInterval(()=>void load(),60000);return()=>{stop=true;clearInterval(t);pending?.abort();};},[goesBack]);
  const ticker=s?.market?.ticker??null;
  // The current round's K joins the list as soon as the engine knows it (rounds from the server lag up to a minute).
  const withCurrent=():Round[]=>{const m=s?.market,K=s?.K;if(!m||!(K>0))return rounds.current;const cur={ticker:m.ticker,open:Date.parse(m.open_time),close:Date.parse(m.close_time),k:K};return [...rounds.current.filter(r=>r.ticker!==m.ticker),cur];};
  // Rebuild the series when the view, timeframe, history or (for Kalshi) the round changes.
  useEffect(()=>{const c=chart.current;if(!c)return;
    // Until you move the chart, each history response opens the standard view (Coinbase's can arrive after the app's own, and
    // keeping that first view would leave it zoomed in on a few candles). Once you have moved it, refreshes keep your view.
    const key=`${view}:${tf}:${view==='kalshi'?ticker:''}`,same=selection.current===key&&previousLoad.current>0,timeRange=same?c.timeScale().getVisibleRange():null;if(!same)userMoved.current=false;selection.current=key;previousLoad.current=loaded;lastUpdate.current=0;
    if(projection.current){for(const l of projection.current.lines)c.removeSeries(l);projection.current=null;}
    if(main.current)c.removeSeries(main.current);for(const l of extra.current)c.removeSeries(l);extra.current=[];if(btcLine.current){c.removeSeries(btcLine.current);btcLine.current=null;}
    const btc=view==='btc',fmt=btc?{type:'price' as const,precision:2,minMove:.01}:{type:'price' as const,precision:1,minMove:.1};
    const m=c.addSeries(CandlestickSeries,{upColor:k.yes,downColor:k.no,wickUpColor:k.yes,wickDownColor:k.no,borderVisible:false,priceFormat:fmt,priceLineColor:k.muted});main.current=m;markers.current=createSeriesMarkers(m,[]);target.current=null;
    if(btc){candles.current=chartCandles(samples.current,minutes.current,tf);m.setData(candles.current.map(x=>({...x,time:ts(x.time)})));
      const kl=c.addSeries(LineSeries,{color:k.warn,lineWidth:1,lineStyle:LineStyle.Dashed,lineType:LineType.WithSteps,priceLineVisible:false,lastValueVisible:false,title:'',crosshairMarkerVisible:false,priceFormat:fmt});
      const kp=kPoints(withCurrent(),candles.current);kl.setData(kp.map(p=>({...p,time:ts(p.time)})));ends.current.set(kl,kp.at(-1)?.time??-Infinity);extra.current=[kl];}
    else{const h:any[]=(s?.history??[]).filter((x:any)=>x.market!=null);candles.current=aggregate(h.map(x=>[x.time,x.market*100]),tf);m.setData(candles.current.map(x=>({...x,time:ts(x.time)})));
      m.createPriceLine({price:50,color:k.line,lineWidth:1,lineStyle:LineStyle.Dotted,axisLabelVisible:false,title:''});
      // The forecast reads as an indicator (2026-10-22, user request): a thick line over a soft halo, green where it sits
      // ≥ 2¢ above Kalshi's price, pink ≥ 2¢ below, blue in line with it; the raw model stays a thin dashed guide.
      const line=(key:'quant'|'model'|'halo',color:string,style:LineStyle)=>{const q=key!=='model';
        const l=c.addSeries(LineSeries,{visible:lines,color,lineWidth:key==='halo'?4:key==='quant'?3:1,lineStyle:style,priceLineVisible:false,lastValueVisible:key==='quant',crosshairMarkerVisible:false,title:key==='quant'?'Forecast':'',priceFormat:fmt});
        const pts=new Map<number,{v:number;gap:number|null}>();for(const x of s?.history??[]){const v=x[q?'quant':'model'];if(v!=null)pts.set(bucketOf(x.time,tf),{v:v*100,gap:q&&x.market!=null?(x.quant-x.market)*100:null});}
        const sorted=[...pts].sort((a,b)=>a[0]-b[0]);l.setData(sorted.map(([t,p])=>q?{time:ts(t),value:p.v,color:gapColor(p.gap,key==='halo'?.3:1)}:{time:ts(t),value:p.v}));ends.current.set(l,sorted.at(-1)?.[0]??-Infinity);return l;};
      const halo=line('halo',gapColor(null,.3),LineStyle.Solid);
      extra.current=[line('quant',k.info,LineStyle.Solid),line('model',k.axis,LineStyle.Dashed),halo];
      // Bitcoin on its own left-hand dollar axis, so the round's target can be drawn on the YES chart (2026-11-04, user
      // request). Only this round's seconds, one point per candle (the bucket's last price).
      const bl=c.addSeries(LineSeries,{priceScaleId:'left',visible:overlay,color:rgba(k.muted,.75),lineWidth:2,priceLineVisible:false,lastValueVisible:true,crosshairMarkerVisible:false,title:'BTC',priceFormat:{type:'price',precision:2,minMove:.01}});
      const from=s?.market?.open_time?Date.parse(s.market.open_time):(candles.current[0]?.time??Infinity)*1000,btcPts=new Map<number,number>();
      for(const [t,p] of samples.current)if(t>=from)btcPts.set(bucketOf(t,tf),p);
      const sortedBtc=[...btcPts].sort((a,b)=>a[0]-b[0]);bl.setData(sortedBtc.map(([t,v])=>({time:ts(t),value:v})));ends.current.set(bl,sortedBtc.at(-1)?.[0]??-Infinity);btcLine.current=bl;}
    c.applyOptions({leftPriceScale:{visible:!btc&&overlay,borderVisible:false,scaleMargins:{top:.12,bottom:.08}}});
    const n=candles.current.length;if(n){if(same&&timeRange&&userMoved.current)c.timeScale().setVisibleRange(timeRange);else {const span=shownFor(view,tf)+3;c.timeScale().setVisibleLogicalRange({from:Math.max(0,n+3-span),to:n+3});}}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[view,tf,loaded,view==='kalshi'?ticker:null]);
  // Patterns (2026-11-28): found in the browser, once per closed candle or history refresh (never on each 4 Hz update), so
  // the engine does no work for them. Only on Bitcoin 1m and 5m, where the study gives them a past record.
  const canRead=view==='btc'&&kindsFor(tf).length>0,reading=canRead&&patterns,closedAt=reading&&s?.engineTime?bucketOf(s.engineTime,tf):0;
  useEffect(()=>{if(!reading||!closedAt)return;
    const hits=keepShown(shown.current.get(tf)??[],detectPatterns(closedCandles(samples.current,tf,closedAt*1000,minutes.current),tf),closedAt-7200);
    shown.current.set(tf,hits);setFound({tf,hits});
  },[reading,closedAt,tf,loaded]);
  const hits=reading&&found.tf===tf?found.hits:NO_HITS,drawn=useMemo(()=>hits.filter(h=>isShape(h.kind)).slice(-DRAWN),[hits]);
  useEffect(()=>{const c=chart.current,m=main.current;if(!c||!m)return;
    if(drawing.current?.series!==m){const lines=new PatternDrawing(c,m);m.attachPrimitive(lines);drawing.current={series:m,lines};}
    drawing.current.lines.setData(drawn);
  },[drawn,view,tf,loaded,view==='kalshi'?ticker:null]);
  // Fills on both charts: buys below the bar, sales above, in the side's colour, at the candle they fell in. Pieces of
  // one order in the same candle show as one mark with the total contracts and their average price. Patterns are dots in
  // the same set, so the chart stacks them clear of the fills.
  useEffect(()=>{const api=markers.current;if(!api)return;
    const fills=groupMarks(marks??[],tf).map(x=>({time:ts(x.bucket),position:x.action==='buy'?'belowBar' as const:'aboveBar' as const,color:x.side==='yes'?k.yes:k.no,shape:x.action==='buy'?'arrowUp' as const:'arrowDown' as const,text:markText(x)})) as SeriesMarker<Time>[];
    const last=hits.at(-1),named=namesToShow(last&&!drawn.includes(last)?[...drawn,last]:drawn,fills.map(f=>({time:Number(f.time),below:f.position==='belowBar'})),tf,nameWidth);
    const dots=hits.map(h=>({time:ts(h.time),position:h.dir===1?'belowBar' as const:'aboveBar' as const,color:h.dir===1?k.yes:k.no,shape:'circle' as const,size:.5,text:named.has(h)?patternName(h.kind,h.dir):''})) as SeriesMarker<Time>[];
    api.setMarkers([...fills,...dots].sort((a,b)=>Number(a.time)-Number(b.time)));
  },[marks,hits,drawn,nameWidth,view,tf,loaded,view==='kalshi'?ticker:null]);
  // The round's target (K, the price to beat) as a level across the Bitcoin chart with its price on the axis, as in
  // Kalshi's app; the dashed step line under it keeps earlier rounds' targets.
  // On the Kalshi YES chart it sits on the Bitcoin overlay's left axis.
  useEffect(()=>{const owner=view==='btc'?main.current:btcLine.current;if(target.current){try{target.current.series.removePriceLine(target.current.line);}catch{}target.current=null;}
    if(owner&&s?.K>0)target.current={series:owner,line:owner.createPriceLine({price:s.K,color:k.warn,lineWidth:2,lineStyle:LineStyle.Dashed,axisLabelVisible:true,title:'Target'})};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[s?.K,view,tf,loaded]);
  // Forecast lines on/off without rebuilding the candles.
  useEffect(()=>{if(view==='kalshi')for(const l of extra.current)l.applyOptions({visible:lines});},[lines,view]);
  // Bitcoin + target overlay on/off: the line, its target and the left axis together.
  useEffect(()=>{btcLine.current?.applyOptions({visible:overlay});chart.current?.applyOptions({leftPriceScale:{visible:view==='kalshi'&&overlay}});},[overlay,view]);
  // Live: each state update moves the last candle (and the K / forecast lines) without redrawing the history.
  useEffect(()=>{const m=main.current;if(!m||!s?.engineTime||!fresh)return;const t=s.engineTime;if(t<=lastUpdate.current)return;lastUpdate.current=t;
    if(s.proxy>0){samples.current.push([t,s.proxy]);while(samples.current.length&&samples.current[0][0]<t-7200000)samples.current.shift();}
    if(view==='btc'){if(!(s.proxy>0))return;
      const c=addPrice(candles.current,t,s.proxy,tf);if(!c)return;m.update({...c,time:ts(c.time)});
      const r=withCurrent().find(x=>t>=x.open&&t<x.close);if(r)extend(extra.current[0],c.time,r.k);}
    else{const b=s.book,price=b?usableMid(b,t,s?.config?.bookStaleMs??5000,1):null,mid=price===null?null:price*100;if(mid==null)return;const c=addPrice(candles.current,t,mid,tf);if(!c)return;m.update({...c,time:ts(c.time)});
      if(s.quant?.p!=null){const gap=s.quant.p*100-mid;extend(extra.current[0],c.time,s.quant.p*100,gapColor(gap));extend(extra.current[2],c.time,s.quant.p*100,gapColor(gap,.3));}if(s.quant?.model!=null)extend(extra.current[1],c.time,s.quant.model*100);if(s.proxy>0)extend(btcLine.current??undefined,c.time,s.proxy);}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[s?.engineTime,fresh,view,tf,loaded]);
  // Future projections are independent line series: they can never become observed candles or leak into OHLC.
  useEffect(()=>{const c=chart.current;if(!c)return;
    const p:PricePrediction|undefined=s?.shortTerm?.horizons?.find((p:PricePrediction)=>p.horizon===horizon);
    if(view!=='btc'||!fresh||!s?.shortTerm?.ready||!p){if(projection.current){for(const l of projection.current.lines)c.removeSeries(l);projection.current=null;}return;}
    const range=c.timeScale().getVisibleRange(),following=!range||Number(range.to)>=Number(candles.current.at(-1)?.time??Infinity),width=c.timeScale().getVisibleLogicalRange();
    if(!projection.current){const lines=[0,1,2].map(i=>c.addSeries(LineSeries,{color:i===0?k.info:'rgba(147,169,245,0.4)',lineWidth:i===0?2:1,lineStyle:LineStyle.Dashed,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false,priceFormat:{type:'price',precision:2,minMove:.01}}));const band=new PriceProjectionBand(c,lines[0]);lines[0].attachPrimitive(band);projection.current={lines,band};}
    const points=priceProjection(p,tf);for(const [i,key] of (['expected','low','high'] as const).entries())projection.current.lines[i].setData(points.map(x=>({time:ts(x.time),value:x[key]})));projection.current.band.setData(points);
    if(following&&!userMoved.current){const end=c.timeScale().timeToIndex(ts(points.at(-1)!.time),false);if(end!==null){const span=width?width.to-width.from:shownFor('btc',tf)+3;c.timeScale().setVisibleLogicalRange({from:Math.max(0,end+3-span),to:end+3});}}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[s?.shortTerm?.time,horizon,view,tf,loaded,fresh]);
  function latest(){const c=chart.current;if(!c)return;userMoved.current=false;const p:PricePrediction|undefined=view==='btc'&&projection.current?s?.shortTerm?.horizons?.find((p:PricePrediction)=>p.horizon===horizon):undefined;
    const endTime=p?Math.floor(p.targetTime/1000):candles.current.at(-1)?.time;if(endTime===undefined)return;const end=c.timeScale().timeToIndex(ts(endTime),true);if(end!==null)c.timeScale().setVisibleLogicalRange({from:Math.max(0,end-shownFor(view,tf)),to:end+3});}
  const first=candles.current[0],last=candles.current.at(-1),K=s?.K,diff=view==='btc'&&last&&K>0?last.close-K:null;
  const label=view==='btc'?`Bitcoin ${tf}-second candles${last?`, last $${last.close.toFixed(2)}`:''}${diff!=null?`, ${diff>=0?'above':'below'} the target by $${Math.abs(diff).toFixed(2)}`:''}`:`Kalshi YES price candles this round${last?`, last ${last.close.toFixed(1)} cents`:''}`;
  return <div>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div role="group" aria-label="Chart" className="flex gap-1">{([['btc','Bitcoin'],['kalshi','Kalshi YES']] as [View,string][]).map(([v,l])=><button key={v} type="button" aria-pressed={view===v} onClick={()=>choose(v,TFS[v].some(([x])=>x===tf)?tf:15)} className={cn(chip(view===v),'font-medium')}>{l}</button>)}</div>
      <div role="group" aria-label="Candle length" className="flex gap-1">{TFS[view].map(([x,l])=><button key={x} type="button" aria-pressed={tf===x} onClick={()=>choose(view,x)} className={chip(tf===x)}>{l}</button>)}</div>
      {view==='kalshi'?<><button type="button" aria-pressed={lines} onClick={toggleLines} className={chip(lines)}>Forecast lines</button><button type="button" aria-pressed={overlay} onClick={toggleOverlay} className={chip(overlay)}>Bitcoin + target</button></>:null}
      <button type="button" aria-pressed={reading} disabled={!canRead} onClick={togglePatterns} className={cn(chip(reading),'disabled:pointer-events-none disabled:opacity-45')}>{canRead?'Patterns':'Patterns: Bitcoin 1m or 5m only'}</button>
      <div className="ml-auto flex flex-wrap items-baseline gap-x-3 text-sm">{view==='btc'?<>
        <span className="num text-lg font-semibold">{last?`$${last.close.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`:'—'}</span>
        {diff!=null?<span className={cn('num',diff>=0?'text-yes':'text-no')}>{diff>=0?'+':'−'}${Math.abs(diff).toFixed(2)} vs target</span>:null}
        <span className="flex items-center gap-1.5 text-xs text-muted"><span aria-hidden className="inline-block w-4 border-t-2 border-dashed border-warn"/>Target{K>0?<span className="num text-fg">${Number(K).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</span>:null}</span></>
        :<><span className="num text-lg font-semibold">{last?`${last.close.toFixed(1)}¢`:'—'}</span><TargetTag s={s} fresh={fresh}/>{lines?<ForecastTag s={s} fresh={fresh}/>:null}</>}</div>
    </div>
    <div className="relative"><div ref={box} role="img" aria-label={label} className="chart-tall mt-3"/>
      {!candles.current.length?<div role="status" className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted">{error?'Waiting for live prices':loaded?(view==='kalshi'?'Waiting for a live two-sided Kalshi book':'Waiting for price samples'):'Loading price history…'}</div>:null}
    </div>
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted"><span>{fresh?'Live updates':'Updates paused'} · {candles.current.length} candles{goesBack&&first&&last?` · ${Math.round((last.time+tf-first.time)/3600)} h loaded`:''}</span>{view==='btc'&&fresh&&s?.shortTerm?.ready?<span className="text-info">Dashed + shade: {horizon===30?'30s':horizon===60?'1m':'3m'} estimate · 80% range</span>:null}<button type="button" className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 hover:bg-surface-2 hover:text-fg" onClick={latest}><LocateFixed aria-hidden className="size-3.5"/>Latest</button></div>
    {goesBack&&olderError?<p className="mt-2 text-xs text-warn">Earlier prices from Coinbase did not load ({olderError}). Trying again every minute.</p>:null}
    {error?<p className="mt-2 text-xs text-warn">The app’s recorded prices are unavailable ({error}); showing {goesBack&&minutes.current.length?'Coinbase history and live prices':'live prices only'}.</p>
      :<p className="mt-2 text-xs text-faint">{view==='btc'?'The model\'s own spot (median of healthy exchange feeds; may differ from official BRTI). Kalshi settles on the last 60 s average against the target (K). Arrows: your fills this round.'+(reading?' Dots: patterns in the last 2 hours, green bullish and pink bearish.':'')+(goesBack?' Minutes the app did not record are Coinbase prices.':' For 12 hours of history, use 1m or 5m: 5s and 15s only have what the app recorded, up to 2 hours.'):(overlay?'Grey line: Bitcoin on the left axis, with the round’s target dashed; above it, YES wins. ':'')+(lines?'Candles: Kalshi YES mid. Thick line: the forecast the signals use, green when it sits 2¢+ above Kalshi’s price, pink 2¢+ below, blue in line; dashed: the raw model. Rising/falling fast = the forecast moved 3+ points in 15 s, a cue to look: Kalshi usually catches up within about a second.':'YES mid this round. Gaps are seconds with no two-sided book. Forecast lines are hidden.')}</p>}
    {reading?<PatternStatus hit={hits.at(-1)??null} tf={tf} now={s?.engineTime??0}/>:null}
    <ShortTermForecast board={s?.shortTerm??null} fresh={fresh} horizon={horizon} onSelect={setHorizon} bitcoin={view==='btc'} k={s?.K}/>
  </div>;
}

/** The latest confirmed pattern and how following it paid on past rounds. A record, never a signal. */
function PatternStatus({hit,tf,now}:{hit:PatternHit|null;tf:number;now:number}){
  const d=hit?describePattern(hit,tf,patternRecord.cells as unknown as PatternCell[]):null,old=hit?Math.floor(hit.confirmed/900)<Math.floor(now/900000):false;
  return <section aria-label="Chart patterns" className="mt-3 border-t border-line pt-3">
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><h3 className="label">Latest pattern</h3>{hit&&d?<>
      <span className={cn('text-sm font-medium',hit.dir===1?'text-yes':'text-no')}>{d.title} {hit.dir===1?'▲ points up':'▼ points down'}</span>
      <span className="num text-xs text-muted">confirmed {hhmm(ts(hit.confirmed))}{old?' · earlier round':''}</span></>:null}</div>
    {d?<><p className={cn('mt-1 text-xs',d.tone==='yes'?'text-yes':d.tone==='warn'?'text-warn':'text-muted')}>{d.line}</p>
      <p className="mt-1 text-xs text-faint">{patternRecord.rounds.toLocaleString()} rounds studied, to {new Date(patternRecord.to*1000).toLocaleDateString([],{month:'short',day:'numeric'})}. A record, not a BUY signal.</p></>
      :<p className="mt-1 text-xs text-muted">No recent pattern found.</p>}
  </section>;
}

/** On the Kalshi YES chart, where Bitcoin sits against the round's target, since the target is a Bitcoin price. */
function TargetTag({s,fresh}:{s:any;fresh:boolean}){
  const K=s?.K,p=fresh?s?.proxy:null;if(!(K>0))return null;const d=p>0?p-K:null;
  return <span className="flex items-baseline gap-1.5 text-xs text-muted"><span aria-hidden className="inline-block w-4 self-center border-t-2 border-dashed border-warn"/>Target <span className="num text-fg">${Number(K).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</span>
    {d!=null?<span className={cn('num',d>=0?'text-yes':'text-no')}>BTC {d>=0?'+':'−'}${Math.abs(d).toFixed(2)}</span>:null}</span>;
}

/** The forecast as an indicator: where it sits against Kalshi's price, and whether it is moving fast right now. */
function ForecastTag({s,fresh}:{s:any;fresh:boolean}){
  const q:number|null=fresh?s?.quant?.p??null:null,b=s?.book,mid=b?.yesBid!=null&&b?.yesAsk!=null?(b.yesBid+b.yesAsk)/2:null;
  const now=s?.engineTime??0,h:any[]=s?.history??[];let then:any=null;for(let i=h.length-1;i>=0;i--)if(h[i].time<=now-WINDOW_MS&&h[i].quant!=null){then=h[i];break;}
  const gap=q!==null&&mid!==null?(q-mid)*100:null,move=q!==null&&then?(q-then.quant)*100:null;
  const fast=move!==null&&Math.abs(move)>=FAST?(move>0?'up':'down'):null,flash=useFlash<HTMLSpanElement>(fast);
  if(q===null)return null;
  const tone=gap!==null&&gap>=GAP?'yes':gap!==null&&gap<=-GAP?'no':'info';
  return <span ref={flash} aria-live="polite" className={cn('inline-flex items-center gap-2 rounded-xl border px-2.5 py-1',tone==='yes'?'border-yes/50 bg-yes-dim/40':tone==='no'?'border-no/50 bg-no-dim/40':'border-info/40 bg-info/10')}>
    <span className="label">Forecast</span><span className={cn('num text-lg font-semibold',tone==='yes'?'text-yes':tone==='no'?'text-no':'text-info')}>{(q*100).toFixed(0)}%</span>
    <span className="text-xs text-fg/85">{gap===null?'':Math.abs(gap)<GAP?'in line with Kalshi':`${gap>0?'▲':'▼'} ${Math.abs(gap).toFixed(0)}¢ ${gap>0?'above':'below'} Kalshi`}</span>
    {fast?<span className={cn('pulse rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase',fast==='up'?'bg-yes text-bg':'bg-no text-bg')}>{fast==='up'?'▲ Rising fast':'▼ Falling fast'}</span>:null}
  </span>;
}
