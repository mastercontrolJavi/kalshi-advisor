import {it,expect} from 'vitest';
import {readView,saveView} from '../src/components/chart-view';
const store=(items:Record<string,string>={})=>({items,getItem:(k:string)=>items[k]??null,setItem(k:string,v:string){items[k]=v;}});
const fresh={view:'btc',tf:300,lines:true,btc:true,patterns:true};
const OLD='panel:price-chart:view:2';
it('opens on Bitcoin 5m with everything on',()=>{expect(readView(store())).toEqual(fresh);});
it('moves an older saved view to Bitcoin 5m once, keeping the other chart settings',()=>{
  expect(readView(store({[OLD]:JSON.stringify({view:'kalshi',tf:15,lines:false,btc:false,patterns:false})}))).toEqual({view:'btc',tf:300,lines:false,btc:false,patterns:false});
});
it('a view chosen after that is remembered, even over the older one',()=>{
  const s=store({[OLD]:JSON.stringify({view:'btc',tf:60,lines:true})});
  saveView(s,{view:'kalshi',tf:15,lines:true,btc:false,patterns:true});
  expect(readView(s)).toEqual({view:'kalshi',tf:15,lines:true,btc:false,patterns:true});
});
it('falls back to Bitcoin 5m when the saved view is damaged, impossible or cannot be read',()=>{
  const s=store();saveView(s,{view:'kalshi',tf:300,lines:true,btc:true,patterns:true});expect(readView(s)).toEqual(fresh);
  for(const bad of ['{oops','null','"x"','[]'])expect(readView({getItem:()=>bad})).toEqual(fresh);
  expect(readView({getItem(){throw new Error('blocked');}})).toEqual(fresh);
  expect(()=>saveView({setItem(){throw new Error('full');}},fresh as any)).not.toThrow();
});
