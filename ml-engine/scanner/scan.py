"""Chart Scanner: technical snapshot of every simulated symbol and interval."""
import numpy as np

from data_collection.market import BASE, candles
from indicators.technical import indicators

PERIODS = (1, 5, 15, 30, 60)


def label(score):
    if score >= 50:
        return "Alcista fuerte"
    if score >= 20:
        return "Alcista"
    if score <= -50:
        return "Bajista fuerte"
    if score <= -20:
        return "Bajista"
    return "Lateral"


def snapshot(df):
    x = indicators(df)
    last = x.iloc[-1]
    # Trend votes from price vs. moving averages and the MACD histogram, each in {-1, 0, 1}.
    trend = float(np.mean(np.sign([last.ema9, last.ema21, last.ema50, last.macd_hist])))
    momentum = float(np.clip((last.rsi - .5) * 2, -1, 1))
    score = int(round(100 * (.6 * trend + .4 * momentum)))
    atr, width = x.atr.tail(200), x.bb_width.tail(200)
    flags = []
    if last.rsi > .7:
        flags.append("Sobrecompra")
    if last.rsi < .3:
        flags.append("Sobreventa")
    if last.bb_width <= width.quantile(.2):
        flags.append("Compresión")
    if last.atr >= atr.quantile(.8):
        flags.append("Volatilidad alta")
    if last.adx > .4:
        flags.append("Tendencia definida")
    close = df.close.to_numpy()
    return dict(
        time=int(df.time.iloc[-1]), price=float(close[-1]),
        change=float(close[-1] / close[-21] - 1), score=score, label=label(score),
        rsi=round(float(last.rsi) * 100, 1), adx=round(float(last.adx) * 100, 1),
        atr=float(last.atr), flags=flags,
    )


def scan(epoch, now, count=260):
    return [dict(symbol=symbol, period=period, **snapshot(candles(symbol, period, epoch, now, count)))
            for symbol in BASE for period in PERIODS]


def quotes(epoch, now):
    """Last closed one-minute price of each symbol, for price alerts."""
    rows = {}
    for symbol in BASE:
        df = candles(symbol, 1, epoch, now, 2)
        rows[symbol] = dict(time=int(df.time.iloc[-1]), price=float(df.close.iloc[-1]))
    return rows
