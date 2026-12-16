import numpy as np


def simulate(prices, probabilities, threshold, stake, payout, fee):
    choices = probabilities.argmax(axis=1)
    active = (choices != 1) & (probabilities.max(axis=1) >= threshold)
    changes = np.diff(prices)
    won = (choices-1)*changes > 0
    gains = np.where(active, np.where(won, stake*payout, -stake)-fee, 0)
    equity = np.r_[0, np.cumsum(gains)]
    return dict(trades=int(active.sum()), wins=int((active & won).sum()),
                net=round(float(equity[-1]), 2), curve=equity.round(2).tolist(),
                drawdown=round(float((np.maximum.accumulate(equity)-equity).max()), 2))
