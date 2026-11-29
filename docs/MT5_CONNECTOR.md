# MT5 connector (read-only continuous publisher)

## Host requirements
- Windows PC/VPS with the broker's MetaTrader 5 desktop terminal installed and already logged in.
- Python 3.10+ and the official `MetaTrader5` Python package.
- The XAUUSD instrument visible in Market Watch. The connector resolves exact `XAUUSD` or `GOLD` first, then an XAUUSD-prefixed broker suffix.

## Configure

Install dependencies:

```powershell
py -m pip install -r connector/requirements.txt
```

Set the application endpoint and ingest token in the Windows environment. Do not commit credentials or place them in source control:

```powershell
$env:VELTRIX_API_URL = "https://YOUR-DEPLOYED-HOST"
$env:VELTRIX_INGEST_TOKEN = "YOUR-INGEST-TOKEN"
$env:VELTRIX_POLL_SECONDS = "5"
py connector/mt5_connector.py
```

### Vercel-protected Preview deployments

The SPARTAN Preview deployment uses Vercel Deployment Protection. For a local Windows MT5 publisher, set the Vercel automation bypass secret as a separate environment variable:

```powershell
$env:VERCEL_AUTOMATION_BYPASS_SECRET = "YOUR-VERCEL-AUTOMATION-BYPASS-SECRET"
```

Create/manage this credential in the SPARTAN Vercel project under **Settings → Deployment Protection → Automation Bypass**. Use only the Preview connector credential. Do not paste it into source code, GitHub, screenshots, or chat. The connector sends it as the `x-vercel-protection-bypass` request header. This bypass only gets the request through Vercel deployment protection; the separate `VELTRIX_INGEST_TOKEN` is still required by the application API.

If the local bypass variable is omitted, the connector sends no Vercel bypass header. Do not disable deployment protection to work around a missing credential.

The URL must be HTTPS. Set `VELTRIX_MT5_SYMBOL` to the exact broker symbol whenever multiple XAUUSD suffixes are visible; the connector stops rather than selecting an arbitrary instrument. The publisher sends an initial history batch (up to 300 completed bars per timeframe), then only newly completed candles. It sends a lightweight M1 heartbeat between candle closes so the API can distinguish a connected but quiet terminal from a stale publisher. It polls all supported timeframes every 5 seconds by default. Configure 2–60 seconds with `VELTRIX_POLL_SECONDS`.

## Data and safety behaviour
- Attaches to the already running terminal session; it does not request or store MT5 passwords.
- Reads symbol metadata, latest tick timestamp and completed candles for M1/M5/M15/M30/H1/H4.
- Excludes the current forming candle (MT5 position zero); only closed candles are published.
- Retries each failed HTTP publish up to three times with bounded backoff, then reconnects to the terminal on the next loop.
- Logs operational status only; it does not print account details or raw market snapshots.
- Contains no `order_send`, order placement, position modification or account modification logic.
- Uses the broker-provided symbol name, digits, point, tick size and tick value. No universal XAUUSD pip convention is assumed.
- MT5 epoch candle/tick timestamps are converted to UTC.
- The bridge requires a reachable deployed API with matching Supabase environment variables and ingest token. This repository alone does not establish a live connection.
- Confirm HFM's applicable terms permit onward redistribution before enabling student access to the feed.
