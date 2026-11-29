"""Read-only, continuously publishing MetaTrader 5 market-data bridge for SPARTAN.

Runs on Windows beside an already logged-in MT5 terminal. It reads quotes and completed
candles only; it never places orders or modifies an account. Configure credentials through
environment variables; do not hardcode them in this file or commit them to source control.
"""
from __future__ import annotations

import json
import logging
import os
import time
from datetime import datetime, timezone
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

TIMEFRAMES = {
    "M1": "TIMEFRAME_M1",
    "M5": "TIMEFRAME_M5",
    "M15": "TIMEFRAME_M15",
    "M30": "TIMEFRAME_M30",
    "H1": "TIMEFRAME_H1",
    "H4": "TIMEFRAME_H4",
}
SYMBOL_CANDIDATES = ("XAUUSD", "GOLD")
HISTORY_BARS = 300
DEFAULT_POLL_SECONDS = 5.0
REQUEST_TIMEOUT_SECONDS = 15
MAX_RETRIES = 3


def utc_iso(epoch_seconds: int | float | None) -> str | None:
    if epoch_seconds is None:
        return None
    return datetime.fromtimestamp(epoch_seconds, tz=timezone.utc).isoformat()


def resolve_symbol(mt5: Any, configured_symbol: str | None = None) -> str | None:
    available = {item.name for item in (mt5.symbols_get() or ())}
    if configured_symbol:
        if configured_symbol not in available or not configured_symbol.upper().startswith("XAUUSD"):
            raise RuntimeError(
                f"Configured symbol {configured_symbol!r} is not an available XAUUSD instrument in Market Watch."
            )
        return configured_symbol

    exact = next((name for name in SYMBOL_CANDIDATES if name in available), None)
    if exact:
        return exact

    suffixed = sorted(name for name in available if name.upper().startswith("XAUUSD"))
    if len(suffixed) > 1:
        raise RuntimeError(
            "Multiple broker XAUUSD symbols are available. Set VELTRIX_MT5_SYMBOL to the exact HFM Market Watch symbol."
        )
    return suffixed[0] if suffixed else None


def completed_bars(mt5: Any, symbol: str, timeframe: int, count: int) -> list[dict[str, Any]]:
    rates = mt5.copy_rates_from_pos(symbol, timeframe, 0, count + 1)
    if rates is None:
        raise RuntimeError(f"MT5 candle request failed: {mt5.last_error()}")
    # MT5 bar index 0 is the still-forming bar. The returned NumPy batch is
    # ordered oldest-to-newest, so the current (newest) bar is the final row.
    closed = rates[:-1]
    bars = []
    for row in closed:
        bars.append({
            "timeUtc": utc_iso(int(row["time"])),
            "open": float(row["open"]),
            "high": float(row["high"]),
            "low": float(row["low"]),
            "close": float(row["close"]),
            "tickVolume": int(row["tick_volume"]),
            "spreadPoints": int(row["spread"]),
            "isComplete": True,
        })
    return bars


def build_symbol_quote(info: Any, tick: Any | None) -> dict[str, Any]:
    """Build broker precision and current quote fields without assuming XAUUSD digits."""
    point = float(info.point)
    bid = float(tick.bid) if tick is not None and float(tick.bid) > 0 else None
    ask = float(tick.ask) if tick is not None and float(tick.ask) > 0 else None
    spread_points = (
        (ask - bid) / point
        if bid is not None and ask is not None and ask >= bid and point > 0
        else None
    )
    return {
        "digits": int(info.digits),
        "point": point,
        "tradeTickSize": float(info.trade_tick_size),
        "tradeTickValue": float(info.trade_tick_value),
        "bid": bid,
        "ask": ask,
        "liveSpreadPoints": spread_points,
        "tickTimeUtc": utc_iso(tick.time) if tick is not None else None,
    }


def publish_batch(api_url: str, token: str, symbol: str, timeframe: str,
                  bars: list[dict[str, Any]], last_tick_utc: str | None,
                  last_completed_candle_utc: str | None = None,
                  symbol_quote: dict[str, Any] | None = None,
                  vercel_bypass_secret: str | None = None) -> int:
    payload = {
        "symbol": symbol,
        "timeframe": timeframe,
        "lastTickUtc": last_tick_utc,
        "lastCompletedCandleUtc": last_completed_candle_utc or (bars[-1]["timeUtc"] if bars else None),
        "candles": bars,
    }
    if symbol_quote is not None:
        payload["symbolQuote"] = symbol_quote
    headers = {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
    }
    # Optional Vercel deployment-protection bypass; separate from the ingest token.
    if vercel_bypass_secret:
        headers["x-vercel-protection-bypass"] = vercel_bypass_secret
    request = Request(
        api_url + "/api/market/candles",
        data=json.dumps(payload, separators=(",", ":"), allow_nan=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    for attempt in range(MAX_RETRIES):
        try:
            with urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                result = json.loads(response.read())
                accepted = result.get("accepted")
                if response.status < 200 or response.status >= 300 or not isinstance(accepted, int):
                    raise RuntimeError("Ingest endpoint returned an unexpected response.")
                return accepted
        except (HTTPError, URLError, TimeoutError, OSError, ValueError, RuntimeError) as exc:
            if attempt + 1 == MAX_RETRIES:
                raise RuntimeError(f"Publish failed after {MAX_RETRIES} attempts: {exc}") from exc
            time.sleep(min(2 ** attempt, 8))
    return 0


def main() -> int:
    logging.basicConfig(
        level=os.getenv("VELTRIX_LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(message)s",
    )
    api_url = os.getenv("VELTRIX_API_URL", "").rstrip("/")
    ingest_token = os.getenv("VELTRIX_INGEST_TOKEN", "")
    vercel_bypass_secret = os.getenv("VERCEL_AUTOMATION_BYPASS_SECRET", "").strip() or None
    if not api_url or not ingest_token:
        logging.error("Set both VELTRIX_API_URL and VELTRIX_INGEST_TOKEN before starting the publisher.")
        return 2
    if not api_url.startswith("https://"):
        logging.error("VELTRIX_API_URL must use HTTPS.")
        return 2

    try:
        poll_seconds = float(os.getenv("VELTRIX_POLL_SECONDS", str(DEFAULT_POLL_SECONDS)))
    except ValueError:
        logging.error("VELTRIX_POLL_SECONDS must be a number.")
        return 2
    if not 2 <= poll_seconds <= 60:
        logging.error("VELTRIX_POLL_SECONDS must be between 2 and 60 seconds.")
        return 2

    try:
        import MetaTrader5 as mt5
    except ImportError:
        logging.exception("MetaTrader5 package is unavailable.")
        return 3

    configured_symbol = os.getenv("VELTRIX_MT5_SYMBOL", "").strip() or None
    last_published: dict[str, int] = {}
    initialized = False
    try:
        while True:
            try:
                if not initialized:
                    if not mt5.initialize():
                        raise RuntimeError(f"MT5 initialize failed: {mt5.last_error()}")
                    initialized = True
                    logging.info("Attached to the running MT5 terminal.")

                terminal = mt5.terminal_info()
                if terminal is None or not terminal.connected:
                    raise RuntimeError("MT5 terminal is disconnected from its broker.")

                symbol = resolve_symbol(mt5, configured_symbol)
                if not symbol:
                    raise RuntimeError("No XAUUSD-prefixed instrument found in Market Watch.")
                if not mt5.symbol_select(symbol, True):
                    raise RuntimeError(f"Could not select {symbol}: {mt5.last_error()}")

                info = mt5.symbol_info(symbol)
                tick = mt5.symbol_info_tick(symbol)
                if info is None:
                    raise RuntimeError(f"Symbol metadata unavailable for {symbol}.")
                last_tick_utc = utc_iso(tick.time) if tick is not None else None
                symbol_quote = build_symbol_quote(info, tick)
                logging.debug(
                    "Resolved %s metadata: digits=%s point=%s tick_size=%s tick_value=%s",
                    symbol, info.digits, info.point, info.trade_tick_size, info.trade_tick_value,
                )

                for label, constant_name in TIMEFRAMES.items():
                    bars = completed_bars(mt5, symbol, getattr(mt5, constant_name), HISTORY_BARS)
                    if not bars:
                        logging.warning("%s returned no completed %s bars.", symbol, label)
                        continue
                    unseen = [
                        bar for bar in bars
                        if int(datetime.fromisoformat(bar["timeUtc"]).timestamp()) > last_published.get(label, 0)
                    ]
                    if not unseen:
                        if label == "M1" and last_published.get("M1"):
                            heartbeat_candle = utc_iso(last_published["M1"])
                            publish_batch(
                                api_url, ingest_token, symbol, label, [], last_tick_utc,
                                heartbeat_candle, symbol_quote, vercel_bypass_secret,
                            )
                        continue
                    latest_completed = unseen[-1]["timeUtc"] if label == "M1" else None
                    accepted = publish_batch(
                        api_url, ingest_token, symbol, label, unseen, last_tick_utc, latest_completed,
                        symbol_quote if label == "M1" else None, vercel_bypass_secret,
                    )
                    last_published[label] = int(datetime.fromisoformat(unseen[-1]["timeUtc"]).timestamp())
                    logging.info("Published %s %s candle(s) for %s.", accepted, label, symbol)

                time.sleep(poll_seconds)
            except KeyboardInterrupt:
                logging.info("Publisher stopped by operator.")
                return 0
            except Exception as exc:
                logging.error("%s", exc)
                if initialized:
                    mt5.shutdown()
                    initialized = False
                time.sleep(min(max(poll_seconds, 5), 30))
    finally:
        if initialized:
            mt5.shutdown()


if __name__ == "__main__":
    raise SystemExit(main())
