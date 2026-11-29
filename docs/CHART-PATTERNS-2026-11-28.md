# Chart patterns on KXBTC15M (2026-11-28)

**No pattern is a proven edge.** One of 31 results, double top / bottom with 15–10 minutes left, had a likely range above
zero. It is marked unconfirmed until rounds after the study date clear the same bar.

## What was tested

- **Rules:** the ones the chart draws (`src/backtest/patterns.ts`). Nine patterns on 1-minute candles, the four
  candlestick patterns on 5-minute candles, bullish and bearish pooled.
- **Data:** 201,635 one-minute Coinbase candles and 13,260 rounds, 2026-07-10 to 2026-11-26.
- **Trade:** the first time a pattern confirms in a round and window, buy its side (bullish YES, bearish NO) at Kalshi's
  closing ask for that minute, hold to settlement, and pay the taker fee. At most one trade per round in each result.
- **Proven:** 100+ trades, a 95% range above zero and both halves positive, on all studied rounds **and** separately on
  rounds opening after 2026-11-28 (Pacific). None of those newer rounds were in the data yet.

Run it again with `npm run backtest` (new rounds), then `npm run patterns:study`, then rebuild the app.

## Kalshi results, per contract after the fee

| Pattern | 15–10 min left | 10–5 | 5–2 |
|---|---|---|---|
| 1m engulfing | −0.8¢ (n 4,086) | −2.0¢ (5,322), loses | −0.4¢ (2,397) |
| 1m hammer / shooting star | −2.6¢ (2,089), loses | −1.3¢ (2,683) | +0.5¢ (975) |
| 1m morning / evening star | −1.0¢ (1,448) | −2.8¢ (2,002), loses | −1.6¢ (922) |
| 1m three soldiers / crows | −0.6¢ (1,332) | −0.4¢ (1,773) | +0.0¢ (563) |
| 1m double top / bottom | **+4.0¢ (589), unconfirmed** | −0.9¢ (660) | +1.0¢ (252) |
| 1m head and shoulders | −0.7¢ (228) | −2.6¢ (303) | +1.1¢ (123) |
| 1m triangle | −1.3¢ (527) | −0.9¢ (573) | −1.8¢ (257) |
| 1m flag | +4.6¢ (187) | −1.0¢ (188) | −4.6¢ (29) |
| 1m range breakout | −1.0¢ (2,475) | −2.7¢ (3,139), loses | −0.6¢ (1,186) |
| 5m engulfing | – | −0.1¢ (2,121) | – |
| 5m hammer / shooting star | – | −1.5¢ (1,306) | – |
| 5m morning / evening star | – | +2.5¢ (578) | – |
| 5m three soldiers / crows | – | −1.3¢ (367) | – |

"Loses" means the whole 95% range is below zero. Every other result's range includes zero, except the unconfirmed one:

- **Double top / bottom, 15–10 min:** won 76.9% at 71.5¢, +4.0¢ (+0.6 to +7.3), halves +3.0¢ and +5.0¢. With 31 results
  and no real edge, about one would be expected above zero by luck. The strong-trend result from October (+2.4¢) looked
  like this too, then made −1.4¢ on new rounds (DECISIONS 68).
- **Flag at 15–10** (+4.6¢, −1.1 to +10.3) and the **5m star at 10–5** (+2.5¢, −0.4 to +5.4) include zero.

High win rates alone are not an edge. Range breakouts won 80.7% with 10–5 minutes left but cost 82.4¢, so they lost money.

## Bitcoin five minutes later

How often Bitcoin had moved the pattern's way (95% range, grouped by hour):

| Pattern | 1m | 5m |
|---|---|---|
| Engulfing | 49.7% (48.9–50.5) | 47.3% (45.6–49.1) |
| Hammer / shooting star | 51.1% (49.9–52.3) | 50.4% (48.2–52.8) |
| Morning / evening star | 49.6% (48.3–50.9) | 49.2% (46.0–52.1) |
| Three soldiers / crows | 46.3% (44.8–47.7) | 47.1% (43.6–50.8) |
| Double top / bottom | 49.8% (47.5–51.9) | – |
| Head and shoulders | 47.0% (43.7–50.4) | – |
| Triangle | 47.9% (45.5–50.6) | – |
| Flag | 46.8% (42.9–50.8) | – |
| Range breakout | 46.8% (45.8–47.9) | – |

No range is entirely above 50%. Three are entirely below it: 1m soldiers / crows, 1m range breakout and 5m engulfing.
Those moves tended to reverse. Betting against a pattern was not tested.

## Limits

- The definitions are textbook ones with fixed thresholds. A trader's own rules could differ and would need their own test.
- The study uses Coinbase candles; the live chart uses the four-exchange median. A borderline pattern can differ.
- Trades use the quote from the minute a pattern confirms, with no delay and no order-size limit, so real fills could be worse.
- 5-minute candles close only at 15, 10 and 5 minutes left. The 15-minute mark had too few usable quotes for a result.
- Not tested: patterns on Kalshi's price, 5s and 15s candles, wedges, cups, or volume.
