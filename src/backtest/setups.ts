/**
 * Chart setups (2026-10-17 pattern study, scripts/pattern-study.ts): the situations a trader reads off the BTC chart,
 * named the same way in the backtest and live so the dashboard can show how the setup on screen did on past rounds.
 * No Node imports: the UI formats these too.
 *  - coinflip: BTC within normal noise of the target (|z| < 0.35) — either side is about 50/50.
 *  - dip: BTC is past the target but its last minute moved back toward it by ≥ 0.5 of a normal minute's move.
 *  - strong: BTC is well past the target (|z| ≥ 1).
 *  - trend: past the target (0.35 ≤ |z| < 1), no dip.
 * z = log(BTC / target) ÷ (volatility × √seconds left): how many normal moves BTC would need to cross back.
 */
import type {RuleResult} from './verdict';
export type SetupKind='coinflip'|'dip'|'strong'|'trend';
export const SETUP_WINDOWS=[{key:'15–10',lo:601,hi:900},{key:'10–5',lo:300,hi:600},{key:'5–2',lo:120,hi:299}] as const;
export type SetupWindow=typeof SETUP_WINDOWS[number]['key'];
export const windowOf=(tau:number):SetupWindow|null=>SETUP_WINDOWS.find(w=>tau>=w.lo&&tau<=w.hi)?.key??null;
/** move1: the last minute's BTC move in normal-minute units; change1: the same in dollars; dist: BTC − target in dollars. */
export interface Setup {kind:SetupKind;side:'yes'|'no';z:number;move1:number|null;change1:number|null;dist:number;window:SetupWindow|null}
/** spot60: BTC 60 s ago (null if unknown); sigma: per-second log volatility. */
export function classifySetup(i:{tau:number;spot:number;k:number;sigma:number;spot60:number|null}):Setup|null{
  if(!(i.sigma>0)||!(i.tau>0)||!(i.spot>0)||!(i.k>0))return null;
  const z=Math.log(i.spot/i.k)/(i.sigma*Math.sqrt(i.tau)),sg=z>=0?1:-1,unit=i.spot*i.sigma*Math.sqrt(60);
  const move1=i.spot60!==null&&i.spot60>0?(i.spot-i.spot60)/unit:null;
  const kind:SetupKind=Math.abs(z)<.35?'coinflip':move1!==null&&sg*move1<=-.5?'dip':Math.abs(z)>=1?'strong':'trend';
  return {kind,side:z>=0?'yes':'no',z,move1,change1:i.spot60!==null&&i.spot60>0?i.spot-i.spot60:null,dist:i.spot-i.k,window:windowOf(i.tau)};
}
/**
 * Every setup was picked out of ~24 cells by the 2026-10-17 pattern study, so a good record on the rounds it was found on
 * can be luck. A setup counts as an edge only once the rounds opening after this time clear the same bar on their own.
 * Forward check 2026-10-28: strong trend 15–10 made +2.4¢ before, −1.4¢ on the 165 rounds after (−6.5 to +3.8).
 */
export const SETUPS_FOUND=Date.UTC(2026,9,17,7)/1000;
/** Buying one side at the ask, held to settlement: RuleResult plus how often it won and the average price paid.
 *  after: the same, on rounds opening after SETUPS_FOUND only (absent in verdicts written before 2026-10-28). */
export interface SetupRecord extends RuleResult {win:number;paid:number;after?:Omit<SetupRecord,'after'>|null}
/** with = the side BTC is on (for a dip: the trend side); against = the other side (for a dip: chasing the bounce). */
export interface SetupStats {window:SetupWindow;kind:SetupKind;with:SetupRecord|null;against:SetupRecord|null}
/** Your own settled rounds in one cell (engine/my-setups.ts): up = rounds that made money; pnl = the whole round as the
 *  app records it (fills + settlement, after fees); staked = price × contracts of every buy; flips = rounds where you
 *  later bought the other side too, and what those rounds made. */
export interface MyRecord {n:number;up:number;pnl:number;staked:number;flips:number;flipPnl:number}
/** with = your first buy was on the side BTC was on; against = the other side (same split as SetupStats). */
export interface MySetupCell {window:SetupWindow;kind:SetupKind;with:MyRecord|null;against:MyRecord|null}
/** rounds = settled rounds placed in a cell; unclassified = settled rounds with no journal tick at the first buy or < 2 min left. */
export interface MySetups {updated:number;rounds:number;unclassified:number;cells:MySetupCell[]}
const c=(x:number)=>`${x>=0?'+':'−'}${Math.abs(x*100).toFixed(1)}¢`;
const usd=(x:number)=>`${x>=0?'+':'−'}$${Math.abs(x).toFixed(Math.abs(x)<1?2:0)}`;
const plus=(a:MyRecord,b:MyRecord):MyRecord=>({n:a.n+b.n,up:a.up+b.up,pnl:a.pnl+b.pnl,staked:a.staked+b.staked,flips:a.flips+b.flips,flipPnl:a.flipPnl+b.flipPnl});
/** Your rounds in the live setup's cell, with YES/NO named the way the history lines name them (with = BTC's side now). */
export function myRecordText(s:Setup,mine:MySetups|null|undefined):string|null{
  if(!mine||!s.window)return null;
  const cell=mine.cells.find(x=>x.window===s.window&&x.kind===s.kind),w=cell?.with??null,a=cell?.against??null;
  if(!w&&!a)return 'Your record here: none of your rounds yet.';
  const t=w&&a?plus(w,a):(w??a)!,yes=s.side==='yes'?'YES':'NO',no=s.side==='yes'?'NO':'YES',rounds=(n:number)=>`${n} round${n===1?'':'s'}`;
  const split=w&&a?`buying ${yes} ${w.n} (${usd(w.pnl)}), ${no} ${a.n} (${usd(a.pnl)})`:`buying ${w?yes:no}`;
  return `Your record here: ${rounds(t.n)}, ${t.up} up, ${usd(t.pnl)} on $${t.staked.toFixed(0)} staked — ${split}.${t.flips?` You flipped sides in ${t.flips} of them (${usd(t.flipPnl)}).`:''}`;
}
const clears=(r:RuleResult)=>r.n>=100&&r.ci[0]>0&&r.early>0&&r.late>0;
export const proven=(r:SetupRecord)=>clears(r)&&!!r.after&&clears(r.after);
export const loses=(r:SetupRecord)=>r.ci[1]<0;
/** Cleared the bar on the rounds it was found on, but not (or not yet) on rounds since. */
function unconfirmedText(r:SetupRecord,found:string){
  const a=r.after;
  return `unconfirmed: since it was found on ${found} ${a?.n?`it made ${c(a.mean)} over ${a.n.toLocaleString()} rounds (likely ${c(a.ci[0])} to ${c(a.ci[1])})`:'it has not been checked on new rounds yet'}`;
}
export const SETUP_TITLE:Record<SetupKind,string>={coinflip:'Coin flip',dip:'Dip in a trend',strong:'Strong trend',trend:'Trend'};
/** One-line verdict for a record: what it made, its range, and whether that is an edge, a loss or a fair price. found = the day the study was run. */
export function recordText(r:SetupRecord|null,what:string,found='Oct 17'){
  if(!r||!r.n)return `${what}: no past rounds yet.`;
  return `${what} won ${Math.round(r.win*100)}% at ${Math.round(r.paid*100)}¢ on average: ${c(r.mean)} per contract after fee over ${r.n.toLocaleString()} rounds (likely ${c(r.ci[0])} to ${c(r.ci[1])}) — ${proven(r)?'a small edge, in both halves of the record and on rounds since it was found':clears(r)?unconfirmedText(r,found):loses(r)?'loses money':'about a fair price, no proven edge'}.`;
}
export function setupTone(st:SetupStats|null,kind:SetupKind):'yes'|'warn'|'neutral'{
  if(kind==='coinflip')return 'warn';const w=st?.with;return w&&proven(w)?'yes':w&&loses(w)?'warn':'neutral';
}
/** What to show for the live setup: a title, the plain-language situation, the history lines and your own record. */
export function describeSetup(s:Setup,stats:SetupStats[]|null|undefined,mine?:MySetups|null){
  const st=stats?.find(x=>x.window===s.window&&x.kind===s.kind)??null,up=s.side==='yes',dir=up?'UP':'DOWN',yes=up?'YES':'NO',no=up?'NO':'YES';
  const away=`BTC $${Math.abs(s.dist).toFixed(0)} ${up?'above':'below'} the target`;
  const title=s.kind==='coinflip'?'Coin flip':`${SETUP_TITLE[s.kind]} ${dir}`;
  const situation=s.kind==='coinflip'?`${away}, within normal noise. Either side is close to 50/50.`
    :s.kind==='dip'?`${away}, but it moved $${Math.abs(s.change1??0).toFixed(0)} back toward it in the last minute.`
    :s.kind==='strong'?`${away}, far enough that it would need an unusually big move to cross back.`:`${away} and holding.`;
  const lines=!s.window?['No past record for this much time left.']
    :s.kind==='coinflip'?[recordText(st?.with??null,`Past rounds, ${s.window} min left: buying ${yes}`),recordText(st?.against??null,`Buying ${no}`)]
    :s.kind==='dip'?[recordText(st?.with??null,`Past dips, ${s.window} min left: buying the trend (${yes})`),recordText(st?.against??null,`Chasing the bounce (${no})`)]
    :[recordText(st?.with??null,`Past rounds, ${s.window} min left: buying ${yes}`),recordText(st?.against??null,`Betting against it (${no})`)];
  return {title,situation,lines,mine:myRecordText(s,mine),tone:setupTone(st,s.kind)};
}
