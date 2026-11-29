"""Offline unit tests for the read-only MT5 market-data bridge."""
import unittest
from types import SimpleNamespace

from mt5_connector import build_symbol_quote, completed_bars, resolve_symbol, utc_iso


class FakeMT5:
    def __init__(self, names, rates=None):
        self.names = names
        self.rates = rates or []

    def symbols_get(self):
        return [SimpleNamespace(name=name) for name in self.names]

    def copy_rates_from_pos(self, symbol, timeframe, start, count):
        return self.rates

    def last_error(self):
        return (0, "no error")


class ConnectorTests(unittest.TestCase):
    def test_prefers_exact_xauusd_symbol(self):
        self.assertEqual(resolve_symbol(FakeMT5(["XAUUSD.a", "XAUUSD", "GOLD"])), "XAUUSD")

    def test_accepts_explicit_suffixed_broker_symbol(self):
        self.assertEqual(resolve_symbol(FakeMT5(["XAUUSD.a", "XAUUSD.r"]), "XAUUSD.r"), "XAUUSD.r")

    def test_rejects_ambiguous_suffixed_symbols(self):
        with self.assertRaisesRegex(RuntimeError, "Multiple broker XAUUSD symbols"):
            resolve_symbol(FakeMT5(["XAUUSD.a", "XAUUSD.r"]))

    def test_accepts_single_suffixed_symbol(self):
        self.assertEqual(resolve_symbol(FakeMT5(["EURUSD", "XAUUSD.r"])), "XAUUSD.r")

    def test_rejects_invalid_explicit_symbol(self):
        with self.assertRaisesRegex(RuntimeError, "not an available XAUUSD"):
            resolve_symbol(FakeMT5(["XAUUSD.r"]), "EURUSD")

    def test_returns_none_when_no_gold_symbol_exists(self):
        self.assertIsNone(resolve_symbol(FakeMT5(["EURUSD", "GBPUSD"])))

    def test_completed_bars_excludes_current_forming_bar(self):
        rates = [
            {"time": 1795900000, "open": 1.0, "high": 1.2, "low": 0.9, "close": 1.1,
             "tick_volume": 10, "spread": 20},
            {"time": 1795900060, "open": 1.1, "high": 1.3, "low": 1.0, "close": 1.2,
             "tick_volume": 11, "spread": 21},
            {"time": 1795900120, "open": 1.2, "high": 1.4, "low": 1.1, "close": 1.3,
             "tick_volume": 12, "spread": 22},
        ]
        bars = completed_bars(FakeMT5(["XAUUSD"], rates), "XAUUSD", 1, 2)
        self.assertEqual(len(bars), 2)
        self.assertTrue(all(bar["isComplete"] for bar in bars))
        self.assertEqual(bars[-1]["close"], 1.2)

    def test_empty_history_is_safe(self):
        self.assertEqual(completed_bars(FakeMT5(["XAUUSD"]), "XAUUSD", 1, 10), [])

    def test_symbol_quote_uses_broker_point_for_live_spread(self):
        info = SimpleNamespace(
            digits=3, point=0.001, trade_tick_size=0.001, trade_tick_value=1.0
        )
        tick = SimpleNamespace(bid=2650.125, ask=2650.145, time=1795900000)
        quote = build_symbol_quote(info, tick)
        self.assertEqual(quote["digits"], 3)
        self.assertAlmostEqual(quote["liveSpreadPoints"], 20.0)
        self.assertEqual(quote["tickTimeUtc"], utc_iso(1795900000))

    def test_symbol_quote_does_not_invent_spread_without_valid_bid_ask(self):
        info = SimpleNamespace(
            digits=2, point=0.01, trade_tick_size=0.01, trade_tick_value=1.0
        )
        tick = SimpleNamespace(bid=0.0, ask=0.0, time=1795900000)
        quote = build_symbol_quote(info, tick)
        self.assertIsNone(quote["bid"])
        self.assertIsNone(quote["ask"])
        self.assertIsNone(quote["liveSpreadPoints"])

    def test_utc_timestamp_conversion_is_explicit(self):
        self.assertTrue(utc_iso(0).endswith("+00:00"))


if __name__ == "__main__":
    unittest.main()
