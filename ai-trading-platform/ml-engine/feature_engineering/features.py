import pandas as pd
from indicators.technical import indicators


def features(df):
    x = indicators(df)
    c, o = df.close, df.open
    body = c-o
    for n in (1, 2, 3, 5, 10):
        x[f"return{n}"] = c.pct_change(n)
    x["range"] = (df.high-df.low)/c
    x["volume"] = df.volume
    x["doji"] = body.abs() < .1*(df.high-df.low)
    x["hammer"] = (o.where(o < c, c)-df.low > body.abs()*2) & (df.high-o.where(o > c, c) < body.abs())
    x["engulfing"] = (body*body.shift() < 0) & (body.abs() > body.shift().abs())
    dt = pd.to_datetime(df.time, unit="s", utc=True).dt
    x["hour"], x["weekday"] = dt.hour, dt.weekday
    return x.astype(float).fillna(0)
