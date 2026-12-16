import unittest
import numpy as np
from app import Market, analyze
from data_collection.market import candles
from feature_engineering.features import features
from preprocessing.labels import labels
from prediction.signals import signal
from backtesting.simulation import simulate


class SimulationTest(unittest.TestCase):
    def test_closed_candles(self):
        epoch = 1800000000
        for period in (1, 5, 15, 30, 60):
            frame = candles("EUR/USD", period, epoch, epoch, 80)
            extended = candles("EUR/USD", period, epoch, epoch+period*60, 81)
            self.assertTrue(frame.equals(extended.iloc[:-1]))
            self.assertTrue(features(frame).equals(features(extended).iloc[:-1]))
            self.assertEqual(79, len(labels(frame)))

    def test_ensemble(self):
        req = Market(symbol="EUR/USD", period=5, epoch=1800000000, now=1800000000,
                     enabled=["XGBoost", "LightGBM", "Random Forest"],
                     threshold=.55, depth=3, trees=20)
        data = analyze(req)
        self.assertEqual(len(data["models"]), 3)
        self.assertEqual(len(data["candles"]), 240)
        self.assertEqual(signal(np.array([.40,.12,.48]), .55)["side"], "HOLD")

    def test_payout_fee_threshold_and_drawdown(self):
        prices = np.array([10., 11., 12., 13., 14., 14.])
        p = np.array([[0,0,1], [1,0,0], [0,1,0], [.4,.2,.4], [0,0,1]])
        result = simulate(prices, p, .6, 10, .8, .1)
        self.assertEqual(result["wins"], 1)
        self.assertEqual(result["trades"], 3)
        self.assertEqual(result["net"], -12.3)
        self.assertEqual(result["drawdown"], 20.2)
