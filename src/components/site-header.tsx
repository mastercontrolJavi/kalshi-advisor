'use client';
import type {ReactNode} from 'react';
import {cn} from '@/lib/utils';
import {pages} from './rail';
type Page='/'|'/paper'|'/bot'|'/analytics'|'/calibration';
/** Shared sticky header: page title (Outfit light, as in Command Central), optional page status on the right.
 *  Page navigation lives in the left rail from md up; on a phone it is the scrolling tab row here. Solid, no blur. */
export function SiteHeader({current,aside,children,bottom}:{current:Page;aside?:ReactNode;children?:ReactNode;bottom?:ReactNode}){
  const title=pages.find(p=>p.href===current)?.title??'Kalshi Advisor';
  return <header className="sticky top-0 z-30 border-b border-line bg-bg">
    <div className="mx-auto flex max-w-[1600px] 3xl:max-w-[2400px] 4xl:max-w-[3200px] flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:gap-x-4 sm:px-6">
      <a href="/" className="flex items-center gap-2 md:hidden"><img src="/icon.svg" alt="" width={28} height={28} className="size-7"/></a>
      <h1 className="font-display text-2xl leading-none font-light sm:text-[28px]">{title}</h1>
      {aside}
      {/* Phones: the pages as a tab row that scrolls on its own instead of the whole page. */}
      <nav aria-label="Pages" className="order-last flex w-full min-w-0 gap-0.5 overflow-x-auto rounded-full border border-line bg-surface p-1 [scrollbar-width:none] md:hidden [&::-webkit-scrollbar]:hidden">{pages.map(l=><a key={l.href} href={l.href} aria-current={current===l.href?'page':undefined}
        className={cn('inline-flex min-h-9 flex-1 items-center justify-center whitespace-nowrap rounded-full px-2 text-sm font-medium transition-colors',current===l.href?'bg-primary text-bg':'text-muted hover:text-fg')}>{l.label}</a>)}</nav>
      <div className="ml-auto flex items-center gap-2 text-sm">{children}</div>
    </div>
    {bottom}
  </header>;
}
