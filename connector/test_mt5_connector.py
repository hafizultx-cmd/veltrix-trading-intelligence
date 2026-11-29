"""Unit tests for deterministic MT5 symbol selection."""
import unittest

from mt5_connector import resolve_symbol


class Symbol:
    def __init__(self, name: str):
        self.name = name


class FakeMT5:
    def __init__(self, names: list[str]):
        self.names = names

    def symbols_get(self):
        return [Symbol(name) for name in self.names]


class ResolveSymbolTests(unittest.TestCase):
    def test_prefers_exact_xauusd_symbol(self):
        self.assertEqual(resolve_symbol(FakeMT5(["XAUUSD.a", "XAUUSD", "GOLD"])), "XAUUSD")

    def test_accepts_explicit_suffixed_broker_symbol(self):
        self.assertEqual(
            resolve_symbol(FakeMT5(["XAUUSD.a", "XAUUSD.r"]), "XAUUSD.r"),
            "XAUUSD.r",
        )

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


if __name__ == "__main__":
    unittest.main()
