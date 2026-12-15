"""Reproducible synthetic OHLCV. The clock advances one simulated minute per minute."""
from functools import lru_cache
import numpy as np
import pandas as pd

BASE = {"EUR/USD": 1.198, "GBP/USD": 1.306, "USD/JPY": 143.7, "AUD/USD": .710}
HISTORY = 120000


@lru_cache(maxsize=4)
def minute_data(symbol, chunks):
    n = chunks * 150000
    base = BASE[symbol]
    seed = 41 + list(BASE).index(symbol)
    # Separate streams ensure extending the history never revises a price.
    rng, trend, wicks, volume = [np.random.default_rng(seed + i*100) for i in range(4)]
    drift = np.repeat(trend.normal(size=n//30), 30)
    move = rng.normal(size=n) + .42 * drift
    close = base * np.exp(np.cumsum(move * .000062))
    previous = np.r_[base, close[:-1]]
    wick = wicks.exponential(.000048, (n, 2)) * base
    return pd.DataFrame(dict(open=previous, high=np.maximum(previous, close)+wick[:, 0],
                             low=np.minimum(previous, close)-wick[:, 1], close=close,
                             volume=volume.integers(30, 210, n) + np.abs(move*55).astype(int)))


def candles(symbol, period, epoch, now, count=1800):
    end = HISTORY + (now - epoch) // 60
    end -= end % period
    frame = minute_data(symbol, end // 150000 + 1).iloc[end-count*period:end]
    result = frame.groupby(np.arange(len(frame)) // period).agg(
        dict(open="first", high="max", low="min", close="last", volume="sum"))
    result["time"] = epoch + (end-HISTORY + (np.arange(count)-count)*period)*60
    return result
