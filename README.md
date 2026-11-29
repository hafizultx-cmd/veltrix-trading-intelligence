# VELTRIX Trading Intelligence

**Precision in Every Move.**

VELTRIX is a standalone, mobile-first XAUUSD market-analysis platform. It is designed around multi-timeframe price action, structural support and resistance, explainable trade setups, auditable signal lifecycle records, and controlled read-only student access.

## Current status

**Foundation UI scaffold committed.** The current application is a front-end shell only. It does not display live or simulated prices, does not calculate trading signals, and does not connect to MT5 or Supabase yet.

## Run locally

Requirements: Node.js 20.9+.

```bash
npm install
npm run dev
```

Open http://localhost:3000.

## Product scope

- Instrument: XAUUSD.
- Market context: H1.
- Active structure: M15.
- Execution analysis: M5.
- Initial release: analysis and signal publication only; no automated order execution.
- Roles: one owner/administrator and up to 10 read-only students.
- Market data: owner-authorised MT5/HFM connection, subject to broker data-redistribution permissions.

## Modules

- **VELTRIX Terminal** — full-screen responsive chart workspace.
- **VELTRIX Intelligence** — multi-timeframe structure and setup analysis.
- **VELTRIX Signals** — signal lifecycle and trade levels.
- **VELTRIX Journal** — immutable signal/event history.
- **VELTRIX Analytics** — performance and risk statistics.
- **VELTRIX Command** — owner administration.
- **VELTRIX Feed** — market-data connection and freshness monitoring.

## Documentation

- [Brand system](docs/BRAND.md)
- [Product specification](docs/PRODUCT_SPEC.md)
- [Architecture and security](docs/ARCHITECTURE.md)

## Security

Never commit credentials, account identifiers, API keys, database credentials, private broker information, production environment files, or student personal data. This repository is public; all committed content must be safe for public disclosure.

## Disclaimer

VELTRIX is an analytical and educational software project, not financial advice or a guarantee of trading outcomes. All strategy rules require historical and forward validation before operational use.
