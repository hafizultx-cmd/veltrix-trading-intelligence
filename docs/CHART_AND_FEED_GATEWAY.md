# Chart rendering and feed gateway

VELTRIX now includes TradingView Lightweight Charts for candlestick rendering and a
client chart component that overlays the Moving Average calculation engine.

The browser polls `/api/market/candles?timeframe=...` every five seconds. The current
API route deliberately returns HTTP 503 with an explicit disconnected status until a
secure MT5 bridge is configured. It does not provide demo or fabricated candles.

The chart accepts chronological OHLC candles with Unix-second timestamps. The MT5
connector must publish only validated completed candles to the gateway; the forming
bar must be excluded from signal calculations. Feed authentication, transport, storage,
and broker redistribution permission remain outstanding integration tasks.
