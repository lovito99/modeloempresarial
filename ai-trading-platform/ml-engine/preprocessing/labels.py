import numpy as np

CLASSES = ["SELL", "HOLD", "BUY"]


def labels(df):
    # Last candle has no label. Never include it in a training or scoring set.
    future = df.close.pct_change().shift(-1).iloc[:-1]
    band = (df.high-df.low).div(df.close).iloc[:-1] * .08
    return np.select([future < -band, future > band], [0, 2], default=1)
