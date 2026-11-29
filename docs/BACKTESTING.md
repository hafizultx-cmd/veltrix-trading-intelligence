# VELTRIX Backtesting Engine

## Purpose

The deterministic research harness in `src/lib/backtesting/backtest.ts` evaluates pre-detected entry candidates against chronological OHLC candles. It is not an execution engine and does not establish profitability.

## Input contract

- Candles must be oldest-first, strictly increasing by timestamp, and contain valid OHLC.
- Candle prices are treated as mid-price.
- `signalIndex` is the closed candle where the setup was detected.
- Entry is attempted at the next candle open.
- Stop-loss and TP1/TP2/TP3 are absolute prices from the candidate's trade plan.
- Candidate IDs must be unique.
- Candidate generation and H1/M15/M5/zone qualification are upstream responsibilities; the backtester does not generate signals.

## Required execution assumptions

All values are explicit in `BacktestConfig`:

- `pipSize`: instrument pip convention from broker metadata or a controlled research configuration.
- `spreadPrice`: full spread in price units; half is applied on each side.
- `slippagePricePerSide`: adverse price slippage for each entry and exit.
- `commissionPipsRoundTurn`: round-turn commission expressed in pip-equivalent units.
- `targetAllocations`: TP1/TP2/TP3 exit weights. They must be non-negative and sum to 1. The engine deliberately has no default allocation.

Do not copy illustrative settings into a live or historical HFM test without verifying the broker's symbol contract and actual historical costs.

## Execution model and limitations

1. Entry is the next candle open with adverse spread and slippage.
2. Exit trigger checks use an executable-price approximation: bid-side range for a long and ask-side range for a short.
3. Stop and target touched in the same OHLC candle produce an `ambiguous` result unless the candle open establishes the order. If the executable open has already crossed one or more targets, those opening-gap target allocations are realised first; a later stop touch in that candle closes the remaining allocation. If additional target levels are only touched intrabar in that same stop candle, the unresolved remainder is marked ambiguous because their order relative to the stop is unknown. If the candle opens through the stop, the stop is known to occur first and the worse executable opening price is used.
4. Target legs are realised conservatively at the target level plus adverse exit slippage, even when the open gaps beyond the target; no price improvement is assumed. A stop exit uses the stop level plus adverse exit slippage unless price gaps through it at the candle open; then the worse executable opening price is used before adverse slippage.
5. Only one candidate may be active before TP2. A new candidate is permitted from the candle where TP2 is reached while the TP3 runner remains open, even if the configured TP2 allocation is zero. If a stop and any unprocessed target are both reachable in the same candle, the trade is ambiguous. An ambiguous outcome halts later candidates for manual review.
6. A remaining open position at end-of-data is not force-liquidated. Previously realised partial exits remain in realised P&L.
7. Confirmed M5 swing-stop events can be derived with `deriveM5TrailingStops` and optionally attached by `runWalkForwardAnalysis` when `trailingStop` is explicitly configured (`leftBars`, `rightBars`, `buffer`). A pivot at index p is confirmed only after its right-side candles close; its stop becomes active at the following candle open. Buy candidates use confirmed swing lows minus buffer; sell candidates use confirmed swing highs plus buffer. Only stops that tighten the initial/prior stop and remain on the protective side of entry are emitted. The backtester applies them only after TP1 was reached on an earlier candle. No break-even stop is inferred.
8. Swap, financing, variable intrabar spread, latency, market impact, partial-fill behavior, broker stop-distance rules, and session/news filters are not yet modeled.
9. The summary is price-pip based, not account-currency return. It does not model lot sizing or account equity exposure.

## Returned metrics

The result includes per-trade entry/exit details, allocation legs, remaining open allocation, gross and net realised pips, win/loss counts, win rate, profit factor, expectancy, maximum realised-equity drawdown in pips, maximum consecutive losses, and ambiguous/end-of-data counts. Realised drawdown aggregates all exits recorded on the same OHLC candle before updating equity, because candle data cannot establish the intrabar ordering of different trades' exits.

Portfolio gross/net P&L and realised drawdown include every closed allocation, including partial exits before a later ambiguous candle or end-of-data. The unresolved remainder is not marked to market. Ambiguous and end-of-data trades are excluded from decisive win/loss, win rate, profit factor, expectancy, average holding-time and consecutive-loss statistics; only fully closed TP/SL outcomes qualify.

## Example

```ts
const result = runBacktest(candles, candidates, {
  pipSize: instrument.pipSize,
  spreadPrice: researchCosts.spreadPrice,
  slippagePricePerSide: researchCosts.slippagePricePerSide,
  commissionPipsRoundTurn: researchCosts.commissionPipsRoundTurn,
  targetAllocations: { tp1: 0.5, tp2: 0.3, tp3: 0.2 },
});
```

The allocation values above are illustrative only. VELTRIX requires the research operator to choose and document actual target weights before running a strategy test.

## Validation required before strategy conclusions

- Use broker-sourced XAUUSD historical candles with symbol suffix and UTC timestamps verified.
- Obtain historical or defensible spread and commission assumptions, including session variation where available.
- Calibrate pip size and price precision from the actual HFM symbol metadata.
- Calibrate gap handling against broker tick data where possible; the OHLC model treats a gap through a stop as an opening-price fill, but still cannot model intrabar liquidity or actual execution.
- Run in-sample and out-of-sample periods, walk-forward tests, and sensitivity analysis.
- Review ambiguous-bar frequency and rejected candidate reasons.
- Independently reconcile sample trades against MT5 chart history.
