"""Expanding-window, one-step-ahead backtest of the selected mean model."""
import numpy as np

from econometrics.models import fit


def walk_forward(candidate, log_price, returns, test=120, refit=20, min_train=300):
    """Predict each of the last `test` returns using only earlier observations.

    The parameters are re-estimated at the start of every block of `refit` steps; inside a
    block the filter is updated with each new observation while the parameters stay fixed.
    `refit=1` re-estimates at every step, as in the original daily script.
    """
    n = len(returns)
    test = min(test, n - min_train)
    if test < 20:
        return None
    positions = np.arange(n - test, n)
    predicted = np.empty(test)
    on_price = candidate["series"] == "log_price"
    endog = log_price if on_price else returns
    shift = int(on_price)  # returns[i] = log_price[i+1] - log_price[i]
    for block in np.array_split(positions, int(np.ceil(test / max(refit, 1)))):
        first, last = int(block[0]), int(block[-1])
        try:
            result = fit(candidate, endog[:first + shift])
            path = result.apply(endog[:last + 1 + shift] * candidate["scale"]).predict(
                start=first + shift, end=last + shift)
            path = np.asarray(path, dtype=float) / candidate["scale"]
            if on_price:
                path = path - log_price[block]
        except Exception:
            path = np.zeros(len(block))
        predicted[block - positions[0]] = path

    actual = returns[positions]
    error = actual - predicted
    up = float(np.mean(actual > 0))
    hits = float(np.mean((actual > 0) == (predicted > 0)))
    return dict(
        observations=int(test),
        refit=int(refit),
        mae=float(np.mean(np.abs(error))),
        rmse=float(np.sqrt(np.mean(error**2))),
        # A zero forecast (pure random walk) counts as "not up", like the original script.
        directional_accuracy=hits,
        up_rate=up,
        # The honest benchmark is always guessing the most frequent direction.
        baseline=max(up, 1 - up),
        beats_baseline=bool(hits > max(up, 1 - up)),
        positions=positions,
        actual=actual,
        predicted=predicted,
    )
