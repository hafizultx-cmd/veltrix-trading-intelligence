# SPARTAN V2 — TradingView indicator

Pine Script v6 XAUUSD price-action indicator aligned with the VELTRIX H1/M15/M5 model.

## Install
1. Open TradingView Supercharts and select the intended XAUUSD broker feed.
2. Set the chart to **5 minutes**.
3. Open Pine Editor, create a new Indicator, and paste `SPARTAN_V2_VELTRIX_MTF.pine`.
4. Save as `SPARTAN V2` and add to chart.
5. Set **Price value per pip** to the convention used by the selected TradingView symbol. Do not assume a universal XAUUSD pip size.

## Included
- Confirmed M15 pivot zones on the M5 chart.
- Previous day high and low references.
- Displacement/origin zones.
- Zone rejection tracking.
- Breakout, retest and confirmation.
- Established-zone reversal.
- Liquidity sweep and reclaim.
- Breakout continuation.
- Confirmed H1 and M15 structure context with M5 execution bias.
- A/B alignment labels; countertrend signals intentionally disabled.
- Structural stop reference and TP ladder: configurable TP1 (default 20 pips), TP2 at the nearest qualified unbroken opposing zone beyond TP1 or +35-pip fallback, and TP3 at the next qualified opposing zone beyond TP2 or +50-pip fallback only when it remains beyond TP2.
- Alert conditions for signal families.

## Limitations
- Indicator only; not an execution strategy or proof of profitability.
- Zone interaction counting is an indicator approximation, not the server-side audited zone engine.
- TP levels are indicator-side approximations; they do not model partial-close allocation, execution costs, dynamic trailing stops or broker-specific fill behaviour. If a structural TP2 lies beyond the +50-pip fallback and no further qualified zone exists, TP3 is intentionally left unavailable rather than placed out of order.
- Spread, commissions, slippage, swap, news, session restrictions and live feed health are not modeled.
- Pine Editor compilation and visual inspection on the user's exact XAUUSD feed remain required. GitHub CI cannot compile Pine Script.
