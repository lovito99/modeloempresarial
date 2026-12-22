"""Mean models: ADF tests and the AR / MA / ARMA / ARIMA grid selected by AIC."""
import warnings

import numpy as np
from statsmodels.tsa.arima.model import ARIMA
from statsmodels.tsa.stattools import adfuller


def adf(series):
    statistic, p_value, lags, nobs, critical, _ = adfuller(series, regression="c", autolag="AIC")
    return dict(statistic=float(statistic), p_value=float(p_value), lags=int(lags),
                observations=int(nobs), critical={k: float(v) for k, v in critical.items()},
                stationary=bool(p_value < .05))


def stationarity(log_price, returns):
    return dict(log_price=adf(log_price), returns=adf(returns))


def family(p, d, q):
    if d:
        return "ARIMA"
    return "AR" if p and not q else "MA" if q and not p else "ARMA" if p else "Media"


def spec(p, d, q, scale=1.0):
    """AR/MA/ARMA model log returns with a constant; ARIMA(p,1,q) models log price.

    statsmodels rejects a constant with d=1, so the price ARIMA has no drift.
    `scale` multiplies the series before estimation: intraday FX returns (~1e-4) make the
    likelihood optimiser stop before converging, so the models are fitted on returns with
    unit variance and every output is converted back to the original units.
    """
    return dict(family=family(p, d, q), series="log_price" if d else "returns",
                order=(p, d, q), trend="n" if d else "c", scale=scale)


def unit_scale(returns):
    std = float(np.std(returns))
    return 1 / std if std > 0 else 1.0


def fit(spec_, endog):
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        return ARIMA(np.asarray(endog) * spec_["scale"], order=spec_["order"],
                     trend=spec_["trend"]).fit()


def criteria(spec_, result):
    """AIC and BIC of the unscaled series: log L(y) = log L(k*y) + n*log(k)."""
    shift = 2 * (result.nobs - result.loglikelihood_burn) * np.log(spec_["scale"])
    return float(result.aic - shift), float(result.bic - shift)


def grid(log_price, returns, max_order=3):
    series = dict(log_price=log_price, returns=returns)
    k = unit_scale(returns)
    candidates = []
    for d in (0, 1):
        for p in range(max_order + 1):
            for q in range(max_order + 1):
                s = spec(p, d, q, k)
                try:
                    result = fit(s, series[s["series"]])
                except Exception:
                    continue
                aic, bic = criteria(s, result)
                if np.isfinite(aic):
                    candidates.append(dict(s, aic=aic, bic=bic, result=result))
    if not candidates:
        raise RuntimeError("No fue posible ajustar modelos AR/MA/ARIMA")
    return sorted(candidates, key=lambda c: c["aic"])


def return_forecast(candidate, last_log_price, horizon):
    """Forecast of the next log returns, whichever series the model was fitted on."""
    forecast = np.asarray(candidate["result"].forecast(steps=horizon), dtype=float)
    forecast = forecast / candidate["scale"]
    if candidate["series"] == "log_price":
        return np.diff(np.r_[last_log_price, forecast])
    return forecast
