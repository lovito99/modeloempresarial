"""Conditional volatility: GARCH, GJR-GARCH and EGARCH with Student t errors."""
import warnings

import numpy as np
from arch import arch_model

from econometrics.models import unit_scale

SPECS = {
    "GARCH(1,1)": dict(vol="GARCH", p=1, o=0, q=1),
    "GJR-GARCH(1,1)": dict(vol="GARCH", p=1, o=1, q=1),
    "EGARCH(1,1)": dict(vol="EGARCH", p=1, o=0, q=1),
}


def fit(residuals):
    """Second stage of ARIMA-GARCH: the variance of the mean model's residuals.

    The mean is already removed, so the GARCH equations use a zero mean.
    """
    # arch optimises best when the series has unit variance. Minute FX returns are tiny.
    k = unit_scale(residuals)
    fitted = []
    for name, kwargs in SPECS.items():
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                result = arch_model(residuals * k, mean="Zero", dist="t",
                                    rescale=False, **kwargs).fit(disp="off", show_warning=False)
        except Exception:
            continue
        if np.isfinite(result.aic):
            fitted.append(dict(name=name, aic=float(result.aic), bic=float(result.bic),
                               result=result))
    if not fitted:
        raise RuntimeError("No se pudo estimar ningún modelo GARCH")
    return sorted(fitted, key=lambda m: m["aic"]), k


def variance(best, k, horizon, seed=7):
    """Variance of each future log return, in the original units."""
    result = best["result"]
    if best["name"].startswith("EGARCH") and horizon > 1:
        # EGARCH has no analytic multi-step forecast. A fixed seed keeps it reproducible.
        forecast = result.forecast(horizon=horizon, method="simulation", simulations=2000,
                                   reindex=False, random_state=np.random.RandomState(seed))
    else:
        forecast = result.forecast(horizon=horizon, reindex=False)
    return np.maximum(np.asarray(forecast.variance.iloc[-1], dtype=float), 0) / k**2
