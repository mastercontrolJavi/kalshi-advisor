import './globals.css';
import type {Viewport} from 'next';
import {Outfit,Inter} from 'next/font/google';
import {Rail} from '@/components/rail';
// Self-hosted at build time by next/font, so the running app makes no font requests.
// 2026-11-21 midnight redesign: the same faces as Ember and Command Central (Outfit light for titles and hero numbers,
// Inter for everything else) so the three desktop apps read as one family.
const display=Outfit({subsets:['latin'],weight:['300','400','500','600'],variable:'--font-display-face',display:'swap'});
const sans=Inter({subsets:['latin'],weight:['400','500','600','700'],variable:'--font-sans-face',display:'swap'});
export const metadata={title:'Kalshi Advisor · BTC 15m',description:'Local Bitcoin probability, discipline and evidence'};
export const viewport:Viewport={width:'device-width',initialScale:1,themeColor:'#090d16'};
export default function Layout({children}:{children:React.ReactNode}){return <html lang="en" className={`${display.variable} ${sans.variable}`}><body><Rail/><div className="with-rail">{children}</div></body></html>;}
