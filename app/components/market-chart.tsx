"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  createChart,
  LineSeries,
  type IChartApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { calculateMovingAverage, type AppliedPrice, type MovingAverageMethod, type PriceCandle } from "@/src/lib/indicators/moving-average";

export type FeedHealth = {
  publisherConnected: boolean;
  quoteFresh: boolean;
  brokerSymbol: string | null;
  latestSpreadPoints: number | null;
  lastTickUtc: string | null;
  lastCompletedCandleUtc: string | null;
  lastSyncUtc: string | null;
  digits: number | null;
  point: number | null;
  bid: number | null;
  ask: number | null;
  liveSpreadPoints: number | null;
};

type Props = {
  timeframe: string;
  onFeedHealth?: (health: FeedHealth) => void;
  maEnabled: boolean;
  maPeriod: number;
  maShift: number;
  maMethod: string;
  maPrice: string;
  maTimeframe: string;
  maColor: string;
  maLineStyle: string;
};

type FeedResponse = {
  candles?: PriceCandle[];
  connected?: boolean;
  publisherConnected?: boolean;
  quoteFresh?: boolean;
  brokerSymbol?: string | null;
  latestSpreadPoints?: number | null;
  lastTickUtc?: string | null;
  lastCompletedCandleUtc?: string | null;
  lastSyncUtc?: string | null;
  symbolQuote?: {
    digits: number;
    point: number;
    tradeTickSize: number;
    tradeTickValue: number;
    bid: number | null;
    ask: number | null;
    liveSpreadPoints: number | null;
    tickTimeUtc: string | null;
    updatedAt: string;
  } | null;
  message?: string;
};

const methodMap: Record<string, MovingAverageMethod> = {
  Simple: "simple",
  Exponential: "exponential",
  Smoothed: "smoothed",
  "Linear Weighted": "linear-weighted",
};
const priceMap: Record<string, AppliedPrice> = {
  Close: "close", Open: "open", High: "high", Low: "low",
  Median: "median", Typical: "typical", Weighted: "weighted",
};

export default function MarketChart({ timeframe, onFeedHealth, maEnabled, maPeriod, maShift, maMethod, maPrice, maTimeframe, maColor, maLineStyle }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [candles, setCandles] = useState<PriceCandle[]>([]);
  const [feedMessage, setFeedMessage] = useState("Waiting for verified MT5 candle data.");

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch(`/api/market/candles?timeframe=${encodeURIComponent(timeframe)}`, { cache: "no-store" });
        const payload = await response.json() as FeedResponse;
        if (!active) return;
        onFeedHealth?.({
          publisherConnected: payload.publisherConnected ?? payload.connected ?? false,
          quoteFresh: payload.quoteFresh ?? false,
          brokerSymbol: payload.brokerSymbol ?? null,
          latestSpreadPoints: payload.latestSpreadPoints ?? null,
          lastTickUtc: payload.lastTickUtc ?? null,
          lastCompletedCandleUtc: payload.lastCompletedCandleUtc ?? null,
          lastSyncUtc: payload.lastSyncUtc ?? null,
          digits: payload.symbolQuote?.digits ?? null,
          point: payload.symbolQuote?.point ?? null,
          bid: payload.symbolQuote?.bid ?? null,
          ask: payload.symbolQuote?.ask ?? null,
          liveSpreadPoints: payload.symbolQuote?.liveSpreadPoints ?? null,
        });
        if (!response.ok || !payload.connected || !payload.candles?.length) {
          setCandles([]);
          setFeedMessage(payload.message || "Market feed is not connected. No sample candles are displayed.");
          return;
        }
        setCandles(payload.candles);
        setFeedMessage("");
      } catch {
        if (active) {
          onFeedHealth?.({
            publisherConnected: false,
            quoteFresh: false,
            brokerSymbol: null,
            latestSpreadPoints: null,
            lastTickUtc: null,
            lastCompletedCandleUtc: null,
            lastSyncUtc: null,
            digits: null,
            point: null,
            bid: null,
            ask: null,
            liveSpreadPoints: null,
          });
          setCandles([]);
          setFeedMessage("Market data endpoint is unavailable. No sample candles are displayed.");
        }
      }
    };
    void load();
    const timer = window.setInterval(load, 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [timeframe, onFeedHealth]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !candles.length) return;
    const chart = createChart(host, {
      width: host.clientWidth,
      height: host.clientHeight,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8c98a9" },
      grid: { vertLines: { color: "rgba(130,145,165,.08)" }, horzLines: { color: "rgba(130,145,165,.08)" } },
      rightPriceScale: { borderColor: "rgba(130,145,165,.18)" },
      timeScale: { borderColor: "rgba(130,145,165,.18)", timeVisible: true, secondsVisible: false },
      crosshair: { mode: 0 },
    });
    chartRef.current = chart;
    const series = chart.addSeries(CandlestickSeries, {
      upColor: "#20b77a", downColor: "#e05252",
      borderUpColor: "#20b77a", borderDownColor: "#e05252",
      wickUpColor: "#20b77a", wickDownColor: "#e05252",
    });
    series.setData(candles.map(c => ({
      time: Math.floor(c.time) as UTCTimestamp,
      open: c.open, high: c.high, low: c.low, close: c.close,
    })));
    if (maEnabled && (maTimeframe === "All timeframes" || maTimeframe === timeframe) && candles.length >= maPeriod) {
      const points = calculateMovingAverage(candles, {
        period: maPeriod,
        shift: maShift,
        method: methodMap[maMethod] || "exponential",
        appliedPrice: priceMap[maPrice] || "close",
      });
      const ma = chart.addSeries(LineSeries, { color: maColor, lineWidth: 2, lineStyle: maLineStyle === "Dashed" ? 2 : maLineStyle === "Dotted" ? 1 : 0, priceLineVisible: false, lastValueVisible: true, title: `MA(${maPeriod})` });
      ma.setData(points.filter(p => p.value !== null).map(p => ({ time: p.time as UTCTimestamp, value: p.value as number })));
    }
    chart.timeScale().fitContent();
    const observer = new ResizeObserver(entries => {
      const entry = entries[0];
      if (entry) chart.applyOptions({ width: Math.floor(entry.contentRect.width), height: Math.floor(entry.contentRect.height) });
    });
    observer.observe(host);
    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
    };
  }, [candles, timeframe, maEnabled, maPeriod, maShift, maMethod, maPrice, maTimeframe, maColor, maLineStyle]);

  if (!candles.length) {
    return <div className="chart-empty"><div className="empty-orbit"><div className="orbit-ring"/><div className="orbit-core">Au</div></div><h2>Awaiting market data</h2><p>{feedMessage}</p><div className="empty-meta"><span className="pulse-dot"/> NO MARKET DATA <span className="meta-divider"/> {timeframe} VIEW SELECTED</div></div>;
  }
  return <div className="market-chart-canvas" ref={hostRef} aria-label={`XAUUSD ${timeframe} candlestick chart`}/>;
}
