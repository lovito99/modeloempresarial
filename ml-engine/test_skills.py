import os
import unittest
from pathlib import Path
from unittest import mock

from app import Clock, Replay, replay, scan, quotes
from data_collection import congress, earnings, news
from data_collection.http import SourceError

EPOCH = 1800000000
SETTINGS = dict(enabled=["Random Forest"], trees=20, depth=3, threshold=.55)


class ScannerTest(unittest.TestCase):
    def test_scan_covers_every_market(self):
        rows = scan(Clock(symbol="EUR/USD", period=5, epoch=EPOCH, now=EPOCH + 3600))
        self.assertEqual(len(rows), 20)
        for r in rows:
            self.assertTrue(-100 <= r["score"] <= 100)
            self.assertTrue(0 <= r["rsi"] <= 100)
        q = quotes(Clock(symbol="EUR/USD", period=1, epoch=EPOCH, now=EPOCH + 3600))
        self.assertEqual(set(q), {"EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"})


class ReplayTest(unittest.TestCase):
    def test_replay_scores_the_next_candle(self):
        req = Replay(symbol="EUR/USD", period=5, epoch=EPOCH, now=EPOCH + 86400,
                     at=EPOCH + 3600, horizon=3, **SETTINGS)
        data = replay(req)
        self.assertEqual(len(data["future"]), 3)
        self.assertEqual(data["future"][0]["time"], data["candles"][-1]["time"] + 300)
        if data["side"] != "HOLD":
            up = data["future"][0]["close"] > data["entry"]
            self.assertEqual(data["outcome"]["won"], up == (data["side"] == "BUY"))

    def test_replay_rejects_the_future(self):
        with self.assertRaises(ValueError):
            Replay(symbol="EUR/USD", period=5, epoch=EPOCH, now=EPOCH + 600, at=EPOCH + 600,
                   **SETTINGS)


RSS = b"""<?xml version="1.0"?><rss><channel>
<item><title>El EUR/USD sube tras el dato de inflaci\xc3\xb3n - Diario</title><link>https://a</link>
<pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate><source url="https://d">Diario</source></item>
<item><title>El d\xc3\xb3lar se fortalece frente al euro</title><link>https://b</link>
<pubDate>Tue, 22 Dec 2026 10:00:00 GMT</pubDate></item>
<item><title>Calendario econ\xc3\xb3mico de la semana</title><link>https://c</link>
<pubDate>Sun, 20 Dec 2026 10:00:00 GMT</pubDate></item>
</channel></rss>"""


class NewsTest(unittest.TestCase):
    def test_parse_and_tone(self):
        items = news.parse(RSS, "EUR/USD")
        self.assertEqual([i["link"] for i in items], ["https://b", "https://a", "https://c"])
        self.assertEqual(items[1]["title"], "El EUR/USD sube tras el dato de inflación")
        self.assertEqual(items[1]["tone"], 1)
        # "euro" is mentioned, so the strong dollar headline is read through the base currency.
        self.assertEqual(news.tone("El dólar se fortalece", "EUR/USD"), -1)
        self.assertEqual(news.tone("El dólar se fortalece", "USD/JPY"), 1)
        self.assertEqual(items[2]["tone"], 0)

    def test_bad_feed(self):
        with self.assertRaises(SourceError):
            news.parse(b"<html", "EUR/USD")


class EarningsTest(unittest.TestCase):
    def test_requires_key(self):
        with mock.patch.dict(os.environ, {"FINNHUB_API_KEY": ""}):
            with self.assertRaises(SourceError):
                earnings.analyst("AAPL")

    def test_summary(self):
        s = earnings.summarize([
            dict(period="2026-09-30", actual=1.2, estimate=1.0, surprisePercent=20),
            dict(period="2026-06-30", actual=0.9, estimate=1.0, surprisePercent=-10),
            dict(period="2026-03-31", actual=1.0, estimate=None),
        ])
        self.assertEqual((s["beats"], s["misses"]), (1, 1))
        self.assertEqual(s["quarters"][0]["period"], "2026-06-30")
        self.assertAlmostEqual(s["average_surprise_pct"], 5)
        self.assertAlmostEqual(s["eps_growth"], 1.2 / .9 - 1)


class CongressTest(unittest.TestCase):
    def test_parses_periodic_transaction_report(self):
        text = (Path(__file__).parent / "fixtures" / "ptr_sample.txt").read_text()
        rows = congress.transactions(text)
        self.assertEqual(len(rows), 7)
        first = rows[0]
        self.assertEqual((first["ticker"], first["type"], first["owner"], first["kind"]),
                         ("BE", "Compra", "Cónyuge", "ST"))
        self.assertEqual((first["amount_min"], first["amount_max"]), (1000001, 5000000))
        self.assertEqual(first["date"], "2026-07-24")
        self.assertEqual(first["description"], "Purchased 10,000 shares.")
        self.assertEqual(rows[4]["ticker"], "INTC")
        self.assertIn("call options", rows[4]["description"])
        self.assertIsNone(rows[-1]["ticker"])
        self.assertEqual(rows[-1]["asset"], "REOF XXV, LLC")
        tickers = congress.summary(rows)
        self.assertEqual(tickers[0]["ticker"], "BE")
        self.assertEqual(tickers[0]["buys"], 4)

    def test_split_amount_is_rejoined_or_dropped(self):
        row = ("SP Versant Media Group, Inc. - Class A Common Stock (VSNT) [ST] E 01/02/2026 "
               "01/02/2026 $15,\n001 - $50,000\nD          : Spinoff.")
        text = "header $200?\n" + row
        self.assertEqual(congress.transactions(text)[0]["amount_min"], 15001)
        broken = text.replace("$15,\n001 - $50,000", "$15")
        self.assertIsNone(congress.transactions(broken)[0]["amount_min"])

    def test_amount_ranges(self):
        self.assertEqual(congress.amount_range("$1,001 - $15,000"), (1001, 15000))
        self.assertEqual(congress.amount_range("Over $50,000,000"), (50000000, None))
