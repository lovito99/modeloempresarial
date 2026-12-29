import unittest

import numpy as np
from pydantic import ValidationError

from app import Workshop, workshop_series
from data_collection.http import SourceError


class WorkshopTest(unittest.TestCase):
    def setUp(self):
        rng = np.random.default_rng(21)
        self.data = dict(symbol="frxEURUSD", period=1, stake=2, payout=.8,
                         times=list(range(60, 601*60, 60)),
                         closes={s: np.exp(rng.normal(0, .0003, 600).cumsum()).tolist()
                                 for s in ("frxEURUSD", "frxGBPUSD")})

    def test_six_models_and_reference_on_identical_test_window(self):
        result = workshop_series(Workshop(**self.data))
        self.assertEqual((480, 120, 0), (result["training"], result["tested"], result["skipped"]))
        self.assertEqual(len(result["metrics"]), 7)
        self.assertEqual(result["predictions"][0]["time"], self.data["times"][480])
        for m in result["metrics"]:
            y = np.array([r["Observado"] for r in result["predictions"]])
            pred = np.array([r[m["name"]] for r in result["predictions"]])
            wins = int((pred*y > 0).sum())
            self.assertAlmostEqual(m["MAE"], abs(y-pred).mean())
            self.assertAlmostEqual(m["net"], 2*(.8*wins - (np.count_nonzero(pred)-wins)))

    def test_no_future_leakage(self):
        initial = workshop_series(Workshop(**self.data))
        for prices in self.data["closes"].values():
            prices[500] *= 1.01
        updated = workshop_series(Workshop(**self.data))
        for m in initial["metrics"]:
            key = m["name"]
            self.assertEqual([r[key] for r in initial["predictions"][:21]],
                             [r[key] for r in updated["predictions"][:21]])

    def test_gap_and_invalid_inputs(self):
        self.data["times"][500:] = [t+60 for t in self.data["times"][500:]]
        result = workshop_series(Workshop(**self.data))
        self.assertEqual(result["skipped"], 12)
        self.data["closes"]["frxEURUSD"] = [1.] * 600
        with self.assertRaises(SourceError):
            workshop_series(Workshop(**self.data))
        self.data["closes"]["frxGBPUSD"].pop()
        with self.assertRaises(ValidationError):
            Workshop(**self.data)
