'use client';
import {usePathname} from 'next/navigation';
import {Gauge,NotebookPen,Bot,ChartColumn,Crosshair} from 'lucide-react';
import {cn} from '@/lib/utils';

export const pages=[
  {href:'/',label:'15-min',title:'Bitcoin 15-min',icon:Gauge},
  {href:'/paper',label:'Paper',title:'Paper trading',icon:NotebookPen},
  {href:'/bot',label:'Bot',title:'Bot',icon:Bot},
  {href:'/analytics',label:'Analytics',title:'Analytics',icon:ChartColumn},
  {href:'/calibration',label:'Calibration',title:'Calibration',icon:Crosshair},
] as const;

/** The left icon rail (Command Central's shell): 72 px, solid panel, the current page is a filled disc. From md up;
 *  phones keep the scrolling tab row in the header instead. */
export function Rail(){
  const path=usePathname();
  return <nav aria-label="Pages" className="fixed inset-y-0 left-0 z-40 hidden w-[72px] flex-col items-center gap-1 border-r border-line bg-surface py-4 md:flex">
    <a href="/" className="mb-4 flex size-11 items-center justify-center" title="Kalshi Advisor"><img src="/icon.svg" alt="Kalshi Advisor" width={30} height={30} className="size-[30px]"/></a>
    {pages.map(p=>{const on=p.href==='/'?path==='/':path?.startsWith(p.href);const Icon=p.icon;
      return <a key={p.href} href={p.href} aria-current={on?'page':undefined} title={p.title} className="group flex w-full flex-col items-center gap-1 py-1.5">
        <span className={cn('flex size-11 items-center justify-center rounded-full transition-colors duration-150',on?'bg-primary text-bg':'text-muted group-hover:bg-surface-2 group-hover:text-fg')}><Icon aria-hidden className="size-[19px]" strokeWidth={1.75}/></span>
        <span className={cn('text-[10.5px] leading-none',on?'text-fg':'text-faint group-hover:text-muted')}>{p.label}</span>
      </a>;})}
  </nav>;
}
