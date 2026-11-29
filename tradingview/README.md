# SPARTAN V2 — TradingView indicator

The updated Pine Script v6 indicator is supplied separately as `SPARTAN_V2_VELTRIX_MTF.pine`.

It carries forward the original SPARTAN V1 XAUUSD naked-price-action indicator and introduces H1 context, M15 structural pivots, M5 execution alignment, liquidity sweep/reclaim and breakout continuation conditions.

**Install:** TradingView Supercharts → XAUUSD chart → M5 → Pine Editor → create Indicator → paste the supplied file → Save as SPARTAN V2 → Add to chart.

Set the pip-size input to the selected XAUUSD feed's convention. Do not assume a universal XAUUSD pip value.

The script is an indicator, not an execution strategy. Its zone interaction counting is an approximation and it does not yet reproduce the full VELTRIX server-side audited-zone, spread/news/session, feed-health or TP1/TP2/TP3 logic. Pine Editor compilation and visual validation on the user's exact TradingView feed are required; GitHub CI cannot compile Pine Script.
