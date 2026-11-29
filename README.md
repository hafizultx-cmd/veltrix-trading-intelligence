# VELTRIX Trading Intelligence

**Precision in Every Move.**

VELTRIX is a standalone, mobile-first XAUUSD market-analysis platform. It is designed around multi-timeframe price action, structural support and resistance, explainable trade setups, auditable signal lifecycle records, and controlled read-only student access.

## Product scope

- Instrument: XAUUSD.
- Market context: H1.
- Active structure: M15.
- Execution analysis: M5.
- Initial release: analysis and signal publication only; no automated order execution.
- Roles: one owner/administrator and up to 10 read-only students.
- Market data: owner-authorised MT5/HFM connection, subject to broker data-redistribution permissions.

## Core modules

- **VELTRIX Terminal** — full-screen responsive chart.
- **VELTRIX Intelligence** — multi-timeframe structure and setup analysis.
- **VELTRIX Signals** — signal lifecycle and trade levels.
- **VELTRIX Journal** — immutable signal/event history.
- **VELTRIX Analytics** — performance and risk statistics.
- **VELTRIX Command** — owner administration.
- **VELTRIX Feed** — market-data connection and freshness monitoring.

## Development status

This repository currently contains the approved brand and initial product/architecture specifications. Application implementation, market-data integration, strategy validation and deployment are not yet complete.

## Security

Never commit credentials, account identifiers, API keys, private broker information, production environment files, or student personal data. Use environment variables and managed secrets. This repository is public; all committed content must be safe for public disclosure.

## Documentation

- [Brand system](docs/BRAND.md)
- [Product specification](docs/PRODUCT_SPEC.md)
- [Architecture and security](docs/ARCHITECTURE.md)
- [Initial setup variables](.env.example)

## Disclaimer

VELTRIX is an analytical and educational software project, not financial advice or a guarantee of trading outcomes. All strategy rules require historical and forward validation before operational use.
