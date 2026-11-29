# MT5 connector probe (read-only)

## Host requirements
- Windows PC/VPS with the broker's MetaTrader 5 desktop terminal installed and already logged in.
- Python 3.10+ and the official `MetaTrader5` Python package.
- XAUUSD visible in Market Watch (the script also searches XAUUSD-prefixed broker suffixes).

Install and run:

```powershell
py -m pip install -r connector/requirements.txt
py connector/mt5_connector.py
```

The script attaches to the currently running terminal session. It does not request or store
MT5 passwords, call `order_send`, modify positions, or place trades. It emits a JSON
snapshot with resolved symbol metadata, latest tick, and up to 300 bars per supported
timeframe. All timestamps are converted to UTC.

## Safety and limitations
- Read-only market-data probe only; no web transport, database writes, retries, or background service yet.
- The current candle returned at position zero may still be forming. Downstream analysis must
  explicitly discard it and use only completed candles.
- Broker suffixes are detected from the terminal's available symbols, not hardcoded.
- Tick size/value, point and digits are broker metadata. Do not assume a universal XAUUSD pip.
- Do not publish terminal account details or raw connector output.
- Confirm broker terms permit any redistribution before sharing data with student accounts.
