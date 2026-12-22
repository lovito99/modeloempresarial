"""ARIMA-GARCH study of one price series. Pure function: no downloads, files or plots."""
import numpy as np
from scipy.stats import norm
from statsmodels.stats.diagnostic import acorr_ljungbox, het_arch

from econometrics import models, volatility
from econometrics.backtest import walk_forward

# Below this |z| of the cumulative forecast the direction is reported as neutral
# (model-implied probability of a rise between 48% and 52%).
NEUTRAL_Z = .05


def ljung_box(residuals, lags=10):
    lags = min(lags, max(1, len(residuals) // 5))
    return float(acorr_ljungbox(residuals, lags=[lags], return_df=True)["lb_pvalue"].iloc[0])


def residuals(candidate):
    values = np.asarray(candidate["result"].resid, dtype=float) / candidate["scale"]
    # The first residual of a d=1 model is the initial level, not an innovation.
    return values[1:] if candidate["series"] == "log_price" else values


def diagnostics(candidate, garch):
    residuals_ = residuals(candidate)
    standardized = np.asarray(garch["result"].std_resid, dtype=float)
    standardized = standardized[np.isfinite(standardized)]
    lags = min(10, max(1, len(residuals_) // 5))
    return dict(
        ljung_box_mean=ljung_box(residuals_),
        arch_lm=float(het_arch(residuals_, nlags=lags)[1]),
        ljung_box_garch=ljung_box(standardized),
    )


def summary(candidate):
    return dict(family=candidate["family"], series=candidate["series"],
                order=list(candidate["order"]), aic=candidate["aic"], bic=candidate["bic"])


def run(close, horizon=5, test=120, refit=20, max_order=3):
    close = np.asarray(close, dtype=float)
    if len(close) < 200 or not np.all(close > 0):
        raise ValueError("Se necesitan al menos 200 precios positivos")
    log_price = np.log(close)
    returns = np.diff(log_price)

    candidates = models.grid(log_price, returns, max_order)
    best = candidates[0]
    best_returns = next(c for c in candidates if c["series"] == "returns")
    best_price = next((c for c in candidates if c["series"] == "log_price"), None)

    garch, k = volatility.fit(residuals(best))
    mu = models.return_forecast(best, log_price[-1], horizon)
    var = volatility.variance(garch[0], k, horizon)
    path_mu, path_sd = np.cumsum(mu), np.sqrt(np.cumsum(var))
    z = np.divide(path_mu, path_sd, out=np.zeros_like(path_mu), where=path_sd > 0)
    last = float(close[-1])
    total = float(np.expm1(path_mu[-1]))

    bt = walk_forward(best, log_price, returns, test, refit)
    return dict(
        observations=int(len(close)),
        last=last,
        stationarity=models.stationarity(log_price, returns),
        models=[summary(c) for c in candidates],
        selected=summary(best),
        best_returns=summary(best_returns),
        best_price=summary(best_price) if best_price else None,
        volatility=[dict(name=g["name"], aic=g["aic"], bic=g["bic"]) for g in garch],
        best_volatility=garch[0]["name"],
        diagnostics=diagnostics(best, garch[0]),
        backtest=bt,
        forecast=dict(
            log_return=mu.tolist(),
            volatility=np.sqrt(var).tolist(),
            price=(last * np.exp(path_mu)).tolist(),
            # Approximate 95% band: Gaussian errors on the cumulative log return.
            lower=(last * np.exp(path_mu - 1.96 * path_sd)).tolist(),
            upper=(last * np.exp(path_mu + 1.96 * path_sd)).tolist(),
            # Model-implied, not calibrated: P(price above the last close at each step).
            up_probability=norm.cdf(z).tolist(),
        ),
        horizon_return=total,
        direction="NEUTRAL" if abs(z[-1]) < NEUTRAL_Z else "ALCISTA" if total > 0 else "BAJISTA",
    )
