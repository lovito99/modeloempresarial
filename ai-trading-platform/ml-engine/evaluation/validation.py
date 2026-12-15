import numpy as np
from training.ensemble import fit
from prediction.signals import vote


def walk_forward(x, y, config, size):
    predictions = []
    for block in np.array_split(np.arange(len(y)-size, len(y)), 3):
        end = block[0]
        # y[end-1] becomes known when candle end closes.
        models = fit(x.iloc[:end], y[:end], config)
        _, probabilities = vote(models, x.iloc[block])
        predictions.append(probabilities)
    return np.vstack(predictions)
