# Chart patterns: design

Approved by the owner on 2026-11-28 ("Yes, build it"). Size: a small change.

**Why.** The owner and a trader friend want the chart to recognise candlestick and chart patterns, so decisions rest on
what has worked instead of guesses. A first check (6 shapes, 13,254 rounds) found none that made money after the fee, so
each pattern is shown with its own measured record.

**Goals**
- A **Patterns** toggle on the price chart that labels patterns and draws the chart shapes.
- Nine patterns, bullish and bearish. Candlesticks: engulfing, hammer / shooting star, morning / evening star, three
  soldiers / crows. Chart shapes: double top / bottom, head and shoulders, triangle, flag, range breakout.
- Bitcoin 1m shows all nine; Bitcoin 5m shows candlesticks only (two hours is 24 candles). Elsewhere the toggle is
  disabled and says why.
- A pattern appears only when its last candle has closed, and stays for the session.
- The latest pattern shows direction, confirmation time, and its past record for that candle length and time left.
- "Proven" needs the existing bar (100+ trades, range above zero, both halves positive) on the rounds studied **and** on
  rounds that open after the study date.

**Non-goals.** No manual drawing tools, no Kalshi YES patterns, no alerts or sounds. No effect on BUY signals, sizing or
the bot. **Anti-goal:** any added work in the engine, or a record that comes from different rules than the drawing.

**Constraints.** Closed candles only, no look-ahead. Missing minutes break a pattern. Live candles come from the
4-exchange median and the study uses Coinbase candles, so a borderline shape can differ; the help text says so.

**Approaches**
1. *Detect in the browser, one shared rule file, offline study* (picked): no engine load, one set of rules.
2. *Detect in the engine*: adds load to the process that keeps the order book current.
3. *AI reads chart screenshots*: slow and inconsistent, so it cannot be given a trustworthy record.

**Builder's calls.** Pooled record for both directions (smaller cells are noisier). Records live in a committed JSON file
the page imports. Repeats of one chart shape within 5 candles are dropped. Only the latest shapes are drawn.
