/** Which chart the price panel opens on, and what it remembers between visits. No DOM: storage is passed in. */
export type View='btc'|'kalshi';
/** tf = candle length in seconds; lines / btc / patterns = the Forecast lines, Bitcoin + target and Patterns buttons. */
export interface ChartView {view:View;tf:number;lines:boolean;btc:boolean;patterns:boolean}
export const TFS:Record<View,[number,string][]>={btc:[[5,'5s'],[15,'15s'],[60,'1m'],[300,'5m']],kalshi:[[5,'5s'],[15,'15s'],[60,'1m']]};
// Bitcoin 5m is the default (2026-11-28, user request: see the 12-hour trend on opening; before that, Kalshi YES 15s). The
// key moved to :3 so it applies once over a view saved under :2, whose button settings are kept.
const DEFAULT:ChartView={view:'btc',tf:300,lines:true,btc:true,patterns:true},KEY='panel:price-chart:view:3',OLD='panel:price-chart:view:2';
export function readView(storage:Pick<Storage,'getItem'>):ChartView{
  const read=(key:string)=>{try{return JSON.parse(storage.getItem(key)??'null');}catch{return null;}};
  const saved=read(KEY),v=saved??read(OLD),on=(k:'lines'|'btc'|'patterns')=>typeof v?.[k]==='boolean'?v[k] as boolean:DEFAULT[k];
  const valid=(saved?.view==='btc'||saved?.view==='kalshi')&&TFS[saved.view as View].some(([x])=>x===saved.tf);
  return {view:valid?saved.view:DEFAULT.view,tf:valid?saved.tf:DEFAULT.tf,lines:on('lines'),btc:on('btc'),patterns:on('patterns')};
}
export function saveView(storage:Pick<Storage,'setItem'>,v:ChartView){try{storage.setItem(KEY,JSON.stringify(v));}catch{}}
