import unittest
import numpy as np
from app import Series, econometrics
from econometrics.backtest import walk_forward
from econometrics.models import grid
from econometrics.pipeline import run


def ar_prices(n=900, phi=.5, seed=3):
    rng = np.random.default_rng(seed)
    r = np.zeros(n)
    for i in range(1, n):
        r[i] = phi * r[i-1] + rng.normal(0, .001)
    return 100 * np.exp(np.cumsum(r))


class EconometricsTest(unittest.TestCase):
    def test_detects_autocorrelation_and_beats_baseline(self):
        close = ar_prices()
        study = run(close, horizon=3, test=100, refit=25, max_order=2)
        self.assertTrue(study["stationarity"]["returns"]["stationary"])
        self.assertFalse(study["stationarity"]["log_price"]["stationary"])
        self.assertNotEqual(study["selected"]["family"], "Media")
        self.assertTrue(study["backtest"]["beats_baseline"])
        f = study["forecast"]
        self.assertEqual(len(f["price"]), 3)
        self.assertTrue(all(lo < p < hi for lo, p, hi in zip(f["lower"], f["price"], f["upper"])))

    def test_backtest_uses_only_past_data(self):
        close = ar_prices(600)
        log_price = np.log(close)
        returns = np.diff(log_price)
        best = next(c for c in grid(log_price, returns, 1) if c["series"] == "returns")
        base = walk_forward(best, log_price, returns, test=50, refit=10)
        # Changing the final return must not change any earlier prediction.
        tampered = returns.copy()
        tampered[-1] *= -50
        shifted = walk_forward(best, log_price, tampered, test=50, refit=10)
        np.testing.assert_allclose(base["predicted"], shifted["predicted"])

    def test_price_model_backtest_matches_returns(self):
        close = ar_prices(600)
        log_price = np.log(close)
        returns = np.diff(log_price)
        price = next(c for c in grid(log_price, returns, 1) if c["order"] == (1, 1, 0))
        bt = walk_forward(price, log_price, returns, test=40, refit=40)
        self.assertGreater(np.corrcoef(bt["predicted"], bt["actual"])[0, 1], .2)

    def test_endpoint_on_simulated_candles(self):
        req = Series(symbol="EUR/USD", period=5, epoch=1800000000, now=1800000000, horizon=4)
        data = econometrics(req)
        self.assertEqual(len(data["forecast"]), 4)
        self.assertEqual(len(data["history"]), 120)
        step = 300
        self.assertEqual(data["forecast"][0]["time"], data["history"][-1]["time"] + step)
        self.assertEqual(data["backtest"]["predictions"][-1]["time"], data["history"][-1]["time"])
        self.assertIn(data["direction"], ("ALCISTA", "BAJISTA", "NEUTRAL"))
