"""
Offline unit tests for Taiwan Stock Analytics Lab (Step 6).

Compatible with both:
  python3 python_lab/test_stock_analytics.py
  pytest python_lab/test_stock_analytics.py
"""

from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from stock_analytics import (  # noqa: E402
    PriceDataError,
    PricePoint,
    ValidatedSeries,
    align_common_dates,
    annualized_volatility,
    build_comparison_table,
    daily_returns,
    drawdown_series,
    load_offline_fixture,
    max_drawdown,
    moving_average,
    normalize_base_100,
    validate_price_points,
)


class TestStockAnalytics(unittest.TestCase):
    def test_synthetic_base_100_and_max_drawdown(self) -> None:
        """[100, 110, 99, 108] -> normalized [100, 110, 99, 108], MDD = -10%."""
        prices = [100.0, 110.0, 99.0, 108.0]
        norm = normalize_base_100(prices)
        self.assertEqual([round(x, 6) for x in norm], [100.0, 110.0, 99.0, 108.0])

        dd = drawdown_series(prices)
        self.assertAlmostEqual(dd[0], 0.0, places=9)
        self.assertAlmostEqual(dd[1], 0.0, places=9)
        self.assertAlmostEqual(dd[2], -0.10, places=9)  # (99/110) - 1 = -0.10
        self.assertAlmostEqual(dd[3], (108.0 / 110.0) - 1.0, places=9)

        mdd = max_drawdown(prices)
        self.assertAlmostEqual(mdd, -0.10, places=9)

    def test_daily_returns(self) -> None:
        prices = [100.0, 110.0, 99.0, 108.0]
        rets = daily_returns(prices)
        self.assertIsNone(rets[0])
        self.assertAlmostEqual(rets[1], 0.10, places=9)
        self.assertAlmostEqual(rets[2], -0.10, places=9)
        self.assertAlmostEqual(rets[3], (108.0 / 99.0) - 1.0, places=9)

    def test_empty_data_raises(self) -> None:
        with self.assertRaises(PriceDataError):
            validate_price_points([], "2330.TW")
        with self.assertRaises(PriceDataError):
            normalize_base_100([])
        with self.assertRaises(PriceDataError):
            drawdown_series([])

    def test_short_sequence_handling(self) -> None:
        short = [100.0, 102.0]
        sma20 = moving_average(short, 20)
        sma50 = moving_average(short, 50)
        self.assertEqual(sma20, [None, None])
        self.assertEqual(sma50, [None, None])
        # Only 1 return observation -> sample std (ddof=1) undefined -> None
        self.assertIsNone(annualized_volatility(short))

    def test_missing_or_nan_values_rejected(self) -> None:
        with self.assertRaises(PriceDataError):
            validate_price_points(
                [PricePoint("2025-01-02", float("nan"))],
                "2330.TW",
            )
        with self.assertRaises(PriceDataError):
            validate_price_points(
                [PricePoint("2025-01-02", None)],  # type: ignore[arg-type]
                "2330.TW",
            )

    def test_non_positive_prices_rejected(self) -> None:
        with self.assertRaises(PriceDataError):
            validate_price_points([PricePoint("2025-01-02", 0.0)], "2330.TW")
        with self.assertRaises(PriceDataError):
            validate_price_points([PricePoint("2025-01-02", -12.5)], "2330.TW")

    def test_duplicate_dates_rejected(self) -> None:
        dup_rows = [
            PricePoint("2025-01-02", 100.0),
            PricePoint("2025-01-02", 101.0),
        ]
        with self.assertRaises(PriceDataError):
            validate_price_points(dup_rows, "2330.TW")

    def test_unsorted_dates_sorted_when_allowed(self) -> None:
        unsorted = [
            PricePoint("2025-01-03", 102.0),
            PricePoint("2025-01-02", 100.0),
        ]
        sorted_rows = validate_price_points(unsorted, "2330.TW", allow_sort=True)
        self.assertEqual([r.date for r in sorted_rows], ["2025-01-02", "2025-01-03"])
        with self.assertRaises(PriceDataError):
            validate_price_points(unsorted, "2330.TW", allow_sort=False)

    def test_common_date_alignment(self) -> None:
        s1 = ValidatedSeries(
            ticker="2330.TW",
            period="1y",
            currency="TWD",
            source="test",
            is_fixture=True,
            points=(
                PricePoint("2025-01-02", 100.0),
                PricePoint("2025-01-03", 110.0),
                PricePoint("2025-01-06", 105.0),
            ),
        )
        s2 = ValidatedSeries(
            ticker="0050.TW",
            period="1y",
            currency="TWD",
            source="test",
            is_fixture=True,
            points=(
                PricePoint("2025-01-03", 50.0),
                PricePoint("2025-01-06", 52.0),
                PricePoint("2025-01-07", 51.0),
            ),
        )
        dates, aligned = align_common_dates([s1, s2])
        self.assertEqual(dates, ["2025-01-03", "2025-01-06"])
        self.assertEqual(aligned["2330.TW"], [110.0, 105.0])
        self.assertEqual(aligned["0050.TW"], [50.0, 52.0])

    def test_annualized_volatility_value(self) -> None:
        prices = [100.0, 110.0, 99.0, 108.0]
        vol = annualized_volatility(prices)
        self.assertIsNotNone(vol)
        assert vol is not None
        expected_rets = [0.10, -0.10, (108.0 / 99.0) - 1.0]
        mean_r = sum(expected_rets) / 3
        sample_std = math.sqrt(sum((r - mean_r) ** 2 for r in expected_rets) / 2)
        self.assertAlmostEqual(vol, sample_std * math.sqrt(252), places=9)

    def test_offline_fixture_integrity(self) -> None:
        fixture_path = Path(__file__).resolve().parent / "fixtures" / "tw_stocks_offline.csv"
        if not fixture_path.exists():
            self.skipTest("fixture CSV not yet generated")
        s_2330 = load_offline_fixture(fixture_path, "2330.TW")
        s_2317 = load_offline_fixture(fixture_path, "2317.TW")
        s_0050 = load_offline_fixture(fixture_path, "0050.TW")
        table = build_comparison_table([s_2330, s_2317, s_0050])
        self.assertEqual(len(table), 3)
        for row in table:
            self.assertTrue(row["is_fixture"])
            self.assertEqual(row["currency"], "TWD")
            self.assertGreaterEqual(int(row["observations"]), 200)
            self.assertLessEqual(float(row["max_drawdown"]), 0.0)


if __name__ == "__main__":
    suite = unittest.defaultTestLoader.loadTestsFromTestCase(TestStockAnalytics)
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    sys.exit(0 if result.wasSuccessful() else 1)
