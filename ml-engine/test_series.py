import unittest
import numpy as np
from pydantic import ValidationError
from app import Bar, BarsModel, BarsSeries, analyze_series, econometrics_series


def bars(n=900, step=300, start=1797000000, volume=False):
    rng = np.random.default_rng(3)
    close = 1.07 * np.exp(np.cumsum(rng.normal(0, .0004, n)))
    prev = np.r_[close[0], close[:-1]]
    return [Bar(time=start + i*step, open=float(o), close=float(c),
                high=float(max(o, c) * 1.0002), low=float(min(o, c) * .9998),
                volume=(100 if volume else None))
            for i, (o, c) in enumerate(zip(prev, close))]


class RealSeriesTest(unittest.TestCase):
    def test_classification_on_supplied_candles(self):
        req = BarsModel(symbol="frxEURUSD", period=5, candles=bars(), enabled=["XGBoost", "Random Forest"],
                        trees=20, depth=3, threshold=.55)
        out = analyze_series(req)
        self.assertEqual(899, out["samples"])           # last candle has no label
        self.assertEqual(179, out["validation"])        # 20% held out
        self.assertEqual(899, sum(out["classes"].values()))
        self.assertIn(out["side"], ("BUY", "SELL", "HOLD"))
        self.assertEqual(["XGBoost", "Random Forest"], [m["name"] for m in out["models"]])
        self.assertTrue(0 <= out["accuracy"] <= 100 and 0 <= out["baseline"] <= 100)

    def test_econometrics_on_supplied_candles(self):
        out = econometrics_series(BarsSeries(symbol="R_100", period=5, candles=bars(), horizon=3))
        self.assertEqual(3, len(out["forecast"]))
        self.assertEqual(out["forecast"][0]["time"], bars()[-1].time + 300)
        self.assertIsNotNone(out["backtest"])

    def test_rejects_unordered_or_short_series(self):
        b = bars()
        with self.assertRaises(ValidationError):
            BarsSeries(symbol="R_100", period=5, candles=b[::-1])
        with self.assertRaises(ValidationError):
            BarsSeries(symbol="R_100", period=5, candles=b[:100])


if __name__ == "__main__":
    unittest.main()
