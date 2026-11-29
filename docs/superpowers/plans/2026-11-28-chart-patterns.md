# Chart Patterns Implementation Plan

> Executed natively in the session that wrote it (the owner approved the design and the start of the build together).

**Goal:** A Patterns toggle that detects, draws and scores candlestick and chart patterns on the Bitcoin chart.

**Architecture:** `src/backtest/patterns.ts` holds pure detection rules. The chart runs them on closed candles in the
browser; `npm run patterns:study` runs the same rules on `data/history.db` and writes the record JSON the chart imports.

**Tech Stack:** TypeScript, lightweight-charts 5.2 primitives, better-sqlite3 (study only), vitest.

**Spec:** `docs/superpowers/specs/2026-11-28-chart-patterns-design.md`

## Global Constraints
- Nothing under `src/engine/` changes. `patterns.ts` has no Node imports.
- Every rule reads candles at or before the confirming one. Chart shapes run on 60 s candles only.
- Rounds last 900 s and close on :00/:15/:30/:45, so seconds left at confirmation = `900 - t % 900`.
- No commits: `main` holds the owner's uncommitted redesign.

## Review Focus
- A feed gap inside a pattern: no pattern spans it (Task 1).
- The open candle, or one built from a few samples after a restart, is never used (Task 1).
- A perfectly flat market: no pattern and no division by zero (Task 1).
- Switching view or candle length with patterns on: no leftover drawing and no error (Task 3, preview).
- A cell with no past trades: says so instead of showing 0% (Task 2).

### Task 1: Detector
**Files:** create `src/backtest/patterns.ts`, `tests/patterns.test.ts`

**Produces**
- `type PatternKind='engulfing'|'hammer'|'star'|'soldiers'|'double'|'shoulders'|'triangle'|'flag'|'breakout'`
- `interface PatternHit {kind:PatternKind;dir:1|-1;time:number;confirmed:number;lines:[number,number][][]}`: `time` is the
  confirming candle's start, `confirmed` its end, both in seconds; `lines` are `[time, price]` polylines.
- `kindsFor(tf:number):PatternKind[]`: 60 gives nine, 300 gives four, anything else none.
- `closedCandles(samples:[number,number][],tf:number,nowMs:number):Candle[]`: needs samples in 80% of the seconds.
- `detectPatterns(candles:Candle[],tf:number):PatternHit[]`, in time order; `patternName(kind,dir)`

- [x] Write failing tests: each kind fires on a hand-built shape and its mirror fires the other way; cutting the future
  off never changes earlier hits; a gap suppresses; flat candles give `[]`; 5m gives candlesticks only;
  `closedCandles` drops the open and the sparse candle.
- [x] Run `npx vitest run tests/patterns.test.ts` (fails), implement, run again (passes). Bearish = the bullish rule on
  negated prices.

### Task 2: Record
**Files:** create `src/backtest/pattern-stats.ts`, `scripts/chart-pattern-study.ts`, `src/backtest/pattern-record.json`,
`tests/pattern-stats.test.ts`; modify `src/backtest/setups.ts` (`recordText` takes the found date; export `proven`, `loses`),
`package.json` (`patterns:study`)

**Produces**
- `interface PatternCell {tf:number;kind:PatternKind;window:SetupWindow;record:SetupRecord}`
- `patternStats(markets,candles,spot,found):PatternCell[]`
- `describePattern(hit,tf,cells):{title:string;line:string;tone:'yes'|'warn'|'neutral'}` in `patterns.ts`

- [x] Failing tests: the trade uses the quote at the confirmation time; one trade per round per cell; a bearish pattern
  buys NO at 1 − bid; the fee is charged; `after` holds only rounds from `found` on; an empty cell says there is no record.
- [x] Implement, pass, then run `npm run patterns:study` and read the results before any UI work.

### Task 3: Chart
**Files:** create `src/components/pattern-drawing.ts`; modify `src/components/price-chart.tsx`, `section-help.tsx`

- [x] `PatternDrawing` (a series primitive like `PriceProjectionBand`) with `setData(hits:PatternHit[])`.
- [x] The toggle uses `chip()`, `aria-pressed`, and the saved view (`patterns` in the same localStorage entry). Detection
  runs once per closed candle or history refresh, never per 4 Hz update. Markers share the fills' plugin, so the chart
  stacks the two instead of drawing one over the other.
- [x] `npm run check`, a build into `.next-verify`, then a preview: on/off, 1m, 5m, 15s, Kalshi YES, narrow width, no
  console errors.

### Task 4: Docs
- [x] DECISIONS 88, README, the help text, and a short results write-up in `docs/`.
