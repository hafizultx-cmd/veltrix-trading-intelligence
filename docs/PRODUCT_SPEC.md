# VELTRIX Product Specification

## Objective

Build a standalone, mobile-first XAUUSD analysis platform with one shared market-data feed and one shared signal engine. The owner controls the system; up to 10 students consume the same analysis and signals in read-only mode.

## Trading framework

- H1: major market context.
- M15: active trading structure.
- M5: execution timeframe.
- Primary mode: Precision Sniper.
- Secondary mode: Active Scalper.
- Countertrend setups are permitted only at established H1 zones and require stricter M15/M5 confirmation.

## Entry setups

1. Breakout and retest: completed candle closes beyond a qualified zone, price retests it, and a rejection is confirmed at candle close. Entry planning is on the next candle.
2. Liquidity sweep and reclaim: price penetrates a prior high/low or qualified zone and closes back through the boundary. Use observable price behaviour; do not claim access to actual liquidity or institutional orders.
3. Established-zone reversal: zone has at least two independent historical rejections, followed by a fresh revisit and confirmed reversal.
4. Breakout continuation: structural break, consolidation beyond the zone and continuation confirmation. Validate separately from breakout/retest.

## Structural zones

- Scan chronologically; do not use future candles or repaint confirmed history.
- Use confirmed pivots and account for pivot confirmation delay.
- Cluster nearby structural prices into zones rather than presenting false precision with single lines.
- Track lifecycle: candidate, observed, strong, established, broken, flip candidate, confirmed flip, invalidated/expired.
- Two independent rejections qualify as strong; three or more as established. Repeated contacts within one consolidation are not independent rejections.
- Track tests, independent rejections, reaction magnitude, time between tests, penetration depth, freshness and prior breaks.
- PDH/PDL are separate references and confluence, not standalone entry triggers.
- Avoid unsupported claims about institutional orders or true liquidity.

## Signal classification

- A: H1, M15 and M5 structurally support the same direction.
- B: valid tactical setup with M15/M5 alignment and H1 neutral or not strongly opposing.
- Countertrend: M5 setup against H1, permitted only at an established H1 zone with stricter confirmation.
- No trade when structure, entry, stop or target requirements fail.
- Classifications describe evidence alignment, not win probability.

## Targets and stop management

- TP1: fixed 20 pips.
- TP2: nearest qualified opposing zone beyond TP1; otherwise +35 pips.
- TP3: next qualified opposing zone beyond TP2; otherwise +50 pips.
- Reverse target direction for SELL.
- Structural targets take priority over fallback distances and require a recorded reason.
- Use the near edge of the opposing zone plus an execution buffer.
- Reject a setup if TP2 cannot be placed beyond TP1.
- XAUUSD pip convention and instrument specifications must be read/configured from the actual MT5 symbol; never hardcode a universal pip size.
- After TP1, use confirmed M5 swing-based trailing stop: below confirmed higher lows for BUY, above confirmed lower highs for SELL. Stops only move in the protective direction.
- Pivot confirmation count and buffer remain configurable and require validation.
- Partial-close allocation and automatic breakeven are not approved defaults.

## Signal lifecycle

- Only one new-entry signal at a time.
- Before TP2, update the existing signal rather than creating a competing new-entry signal.
- After TP2, a new independent signal may be generated while a TP3 runner remains open.
- Preserve every signal and event; never delete or silently overwrite history.
- Statuses include TP1 reached, TP2 reached, TP3 reached, trailing stop hit, SL stopped out and cancelled before entry.
- Record entry, SL, targets, setup, reasons, timeframe context, event timestamps, exit prices, realised pips and R-multiple.
- Win/loss classification uses realised net result after partial exits. Break-even is separate; open signals are excluded from win rate.

## Interface

- Chart-first layout with approximately 90% of available screen area devoted to the chart when practical.
- Mobile-first portrait and landscape layouts.
- Interactive pan, zoom, crosshair, OHLC and price/time scales.
- Timeframes: M1, M5, M15, M30, H1 and H4.
- Show relevant qualified zones and the latest active signal by default.
- Hide historical signals and invalidated/minor zones by default; retain them in Journal.
- Signal explanations appear on marker tap.
- Auto theme follows device/system appearance.

## Access model

- Owner: full administrative and configuration access.
- Students: read-only access to the shared chart, analysis, signals, journal and statistics.
- Enforce permissions in server-side policies and database rules, not merely in the UI.
- Owner can create, suspend and revoke student accounts.
- Student access to shared broker-derived market data is conditional on explicit permission under the broker's applicable terms.

## Validation

Backtest each setup independently and together. Use chronological, no-look-ahead testing, realistic spread/slippage assumptions, out-of-sample validation and forward testing. Do not publish unsupported accuracy or profitability claims.
