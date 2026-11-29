# VELTRIX market-data and indicator foundation

## Moving Average engine

`src/lib/indicators/moving-average.ts` provides SMA, EMA, SMMA and LWMA calculations.
It accepts chronological OHLC candles and supports Close, Open, High, Low, Median,
Typical and Weighted applied prices. Positive shift moves the plotted value forward
on the chart; negative shift moves it backward. Insufficient warm-up bars are null.
EMA and SMMA are seeded with the first period's SMA. Calculations are causal and do
not read future candles.

The engine does not fetch market data, infer missing bars, or generate sample prices.
Only completed, validated candles should be supplied for signal analysis.

## Market-data contracts

`src/lib/market-data/contracts.ts` defines the shared symbol metadata, OHLC candle,
and feed-health structures. Prices, digits, tick size/value and spread units must be
taken from the resolved broker symbol metadata rather than universal XAUUSD constants.

## Current limitation

The web shell still has no chart rendering library or live MT5 feed. The Moving Average
settings UI is present, and this commit adds its calculation engine and data contracts.
Plotting on the chart will be wired after the chart component and authorised feed adapter
are integrated. No market bars or trading signals are fabricated.
