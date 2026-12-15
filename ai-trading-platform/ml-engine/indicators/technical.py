import pandas as pd
import numpy as np


def indicators(df):
    c, h, low = df.close, df.high, df.low
    delta = c.diff()
    ema = lambda series, n: series.ewm(span=n, adjust=False).mean()
    gain, loss = ema(delta.clip(lower=0), 14), ema((-delta).clip(lower=0), 14)
    macd = ema(c, 12)-ema(c, 26)
    tr = pd.concat([h-low, (h-c.shift()).abs(), (low-c.shift()).abs()], axis=1).max(axis=1)
    atr = ema(tr, 14)
    up, down = h.diff(), -low.diff()
    pos = ema(up.where((up > down) & (up > 0), 0), 14)/atr
    neg = ema(down.where((down > up) & (down > 0), 0), 14)/atr
    mean, sigma = c.rolling(20).mean(), c.rolling(20).std()
    floor = low.rolling(14).min()
    return pd.DataFrame({
        **{f"ema{n}": c/ema(c, n)-1 for n in (9, 21, 50, 200)},
        "sma": c/mean-1, "rsi": gain/(gain+loss), "macd": macd/c,
        "macd_hist": (macd-ema(macd, 9))/c, "atr": atr/c,
        "stochastic": (c-floor)/(h.rolling(14).max()-floor),
        "adx": ema((pos-neg).abs()/(pos+neg), 14),
        "bb_width": 4*sigma/mean, "zscore": (c-mean)/sigma,
        "std": c.pct_change().rolling(20).std(),
    }).replace([np.inf, -np.inf], np.nan)
