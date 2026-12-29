import numpy as np
from training.ensemble import fit
from prediction.signals import vote


def walk_forward(x, y, config, size, valid=None):
    predictions = []
    for block in np.array_split(np.arange(len(y)-size, len(y)), 3):
        end = block[0]
        # y[end-1] becomes known when candle end closes.
        indices = slice(end) if valid is None else np.flatnonzero(valid[:end])
        models = fit(x.iloc[indices], y[indices], config)
        _, probabilities = vote(models, x.iloc[block])
        predictions.append(probabilities)
    return np.vstack(predictions)
