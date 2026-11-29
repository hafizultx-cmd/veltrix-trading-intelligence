"""Read-only MetaTrader 5 market-data probe for VELTRIX.

Runs on Windows where the MetaTrader5 terminal package and a running terminal exist.
It attaches to the currently open terminal session; it does not accept/store credentials
and contains no order placement or account modification calls.
"""
from __future__ import annotations

import json
import os
from urllib.request import Request, urlopen
from urllib.error import URLError, HTTPError
from datetime import datetime, timezone
from typing import Any

TIMEFRAMES = {
    "M1": "TIMEFRAME_M1",
    "M5": "TIMEFRAME_M5",
    "M15": "TIMEFRAME_M15",
    "M30": "TIMEFRAME_M30",
    "H1": "TIMEFRAME_H1",
    "H4": "TIMEFRAME_H4",
}
SYMBOL_CANDIDATES = ("XAUUSD", "GOLD")


def utc_iso(epoch_seconds: int | float | None) -> str | None:
    if epoch_seconds is None:
        return None
    return datetime.fromtimestamp(epoch_seconds, tz=timezone.utc).isoformat()


def json_safe(value: Any) -> Any:
    if hasattr(value, "_asdict"):
        return {key: json_safe(item) for key, item in value._asdict().items()}
    if isinstance(value, dict):
        return {key: json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [json_safe(item) for item in value]
    return value


def main() -> int:
    try:
        import MetaTrader5 as mt5
    except ImportError:
        print(json.dumps({
            "connected": False,
            "message": "MetaTrader5 Python package is not installed. Install it on the Windows MT5 host.",
        }))
        return 2

    try:
        if not mt5.initialize():
            print(json.dumps({
                "connected": False,
                "message": f"MT5 initialize failed: {mt5.last_error()}",
            }))
            return 3

        terminal = mt5.terminal_info()
        if terminal is None or not terminal.connected:
            print(json.dumps({
                "connected": False,
                "terminalConnected": bool(terminal and terminal.connected),
                "message": "MT5 terminal is not connected to its broker.",
            }))
            return 4

        symbols = mt5.symbols_get() or ()
        available = {item.name for item in symbols}
        resolved = next((name for name in SYMBOL_CANDIDATES if name in available), None)
        if resolved is None:
            resolved = next((name for name in available if name.upper().startswith("XAUUSD")), None)

        if resolved is None:
            print(json.dumps({
                "connected": True,
                "terminalConnected": True,
                "symbolResolved": False,
                "message": "No XAUUSD-like symbol was found. Check Market Watch and broker symbol naming.",
            }))
            return 5

        if not mt5.symbol_select(resolved, True):
            print(json.dumps({
                "connected": True,
                "symbolResolved": False,
                "resolvedSymbol": resolved,
                "message": f"Could not select {resolved}: {mt5.last_error()}",
            }))
            return 6

        info = mt5.symbol_info(resolved)
        tick = mt5.symbol_info_tick(resolved)
        if info is None:
            raise RuntimeError(f"symbol_info unavailable for {resolved}")

        snapshot: dict[str, Any] = {
            "connected": True,
            "terminalConnected": True,
            "symbolResolved": True,
            "resolvedSymbol": resolved,
            "capturedAtUtc": datetime.now(timezone.utc).isoformat(),
            "symbol": {
                "name": info.name,
                "digits": info.digits,
                "point": info.point,
                "tradeTickSize": info.trade_tick_size,
                "tradeTickValue": info.trade_tick_value,
                "volumeMin": info.volume_min,
                "volumeMax": info.volume_max,
                "volumeStep": info.volume_step,
            },
            "tick": None if tick is None else {
                "timeUtc": utc_iso(tick.time),
                "bid": tick.bid,
                "ask": tick.ask,
                "last": tick.last,
                "spreadPoints": round((tick.ask - tick.bid) / info.point) if info.point else None,
            },
            "candles": {},
        }

        for label, constant_name in TIMEFRAMES.items():
            timeframe = getattr(mt5, constant_name)
            # Request a bounded history window; MT5 returns oldest-to-newest.
            rates = mt5.copy_rates_from_pos(resolved, timeframe, 0, 301)
            if rates is None:
                snapshot["candles"][label] = {"error": str(mt5.last_error()), "bars": []}
                continue
            # MT5 returns oldest-to-newest; its final record is the forming bar.
            completed_rates = rates[:-1]
            bars = []
            for row in completed_rates:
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
            snapshot["candles"][label] = {"bars": bars}

        api_url = os.getenv("VELTRIX_API_URL", "").rstrip("/")
        ingest_token = os.getenv("VELTRIX_INGEST_TOKEN", "")
        if api_url and ingest_token:
            published = {}
            for label, candle_set in snapshot["candles"].items():
                if not candle_set.get("bars"):
                    published[label] = {"accepted": 0, "error": candle_set.get("error", "No completed bars")}
                    continue
                payload = {
                    "symbol": resolved,
                    "timeframe": label,
                    "lastTickUtc": snapshot["tick"]["timeUtc"] if snapshot["tick"] else None,
                    "candles": candle_set["bars"],
                }
                request = Request(
                    api_url + "/api/market/candles",
                    data=json.dumps(payload, separators=(",", ":")).encode("utf-8"),
                    headers={"Authorization": "Bearer " + ingest_token, "Content-Type": "application/json"},
                    method="POST",
                )
                try:
                    with urlopen(request, timeout=15) as response:
                        published[label] = {"httpStatus": response.status, "result": json.loads(response.read())}
                except (HTTPError, URLError, TimeoutError) as exc:
                    published[label] = {"error": str(exc)}
            snapshot["publish"] = published
        elif api_url or ingest_token:
            snapshot["publish"] = {"error": "Set both VELTRIX_API_URL and VELTRIX_INGEST_TOKEN."}

        print(json.dumps(snapshot, separators=(",", ":"), allow_nan=False))
        return 0
    except Exception as exc:
        print(json.dumps({"connected": False, "message": str(exc)}))
        return 10
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    raise SystemExit(main())
