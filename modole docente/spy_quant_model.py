#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
SPY Quantitative Forecasting System
AR / MA / ARMA / ARIMA + GARCH / EGARCH / GJR-GARCH
Data source: Yahoo Finance via yfinance (research/education use).

Run:
    pip install -r requirements.txt
    python spy_quant_model.py
    python spy_quant_model.py --period 5y --horizon 5 --backtest-days 126
"""

from __future__ import annotations

import argparse
import json
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import yfinance as yf
import matplotlib.pyplot as plt

from scipy.stats import norm
from statsmodels.tsa.arima.model import ARIMA
from statsmodels.tsa.stattools import adfuller
from statsmodels.stats.diagnostic import acorr_ljungbox, het_arch
from arch import arch_model
from sklearn.metrics import mean_absolute_error, mean_squared_error

warnings.filterwarnings("ignore")


def download_data(ticker: str, period: str) -> pd.DataFrame:
    """Download split/dividend-adjusted OHLCV prices."""
    df = yf.download(
        ticker, period=period, interval="1d",
        auto_adjust=True, progress=False, threads=False
    )
    if df.empty:
        raise RuntimeError("No se descargaron datos. Verifica conexión/ticker.")
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = df.columns.get_level_values(0)
    required = {"Close"}
    if not required.issubset(df.columns):
        raise RuntimeError(f"Falta columna Close. Columnas recibidas: {list(df.columns)}")
    df = df.sort_index().dropna(subset=["Close"])
    df.index = pd.to_datetime(df.index).tz_localize(None)
    return df


def stationarity_report(log_price: pd.Series, returns: pd.Series) -> dict:
    rows = {}
    for name, series in [("log_price", log_price), ("log_returns", returns)]:
        result = adfuller(series.dropna(), regression="c", autolag="AIC")
        rows[name] = {
            "adf_statistic": float(result[0]),
            "p_value": float(result[1]),
            "lags": int(result[2]),
            "observations": int(result[3]),
            "critical_values": {k: float(v) for k, v in result[4].items()},
            "stationary_at_5pct": bool(result[1] < 0.05),
        }
    return rows


def fit_arima_grid(returns: pd.Series, log_price: pd.Series,
                   max_p: int = 3, max_q: int = 3):
    """
    Compare AR, MA and ARMA on stationary log returns, and ARIMA on log price.
    ARIMA uses d=1 when the log-price ADF test indicates a unit root.
    """
    candidates = []
    ret_arr = returns.to_numpy()
    lp_arr = log_price.to_numpy()

    for p in range(max_p + 1):
        for q in range(max_q + 1):
            try:
                fit = ARIMA(ret_arr, order=(p, 0, q), trend="c").fit()
                family = ("AR" if q == 0 and p > 0 else
                          "MA" if p == 0 and q > 0 else
                          "ARMA" if p > 0 and q > 0 else "Mean")
                candidates.append({
                    "family": family, "series": "log_returns",
                    "order": (p, 0, q), "aic": float(fit.aic),
                    "bic": float(fit.bic), "fit": fit,
                })
            except Exception:
                continue

    # Price-level ARIMA: log price is differenced once for the usual random-walk-like level.
    # In statsmodels, d=1 requires trend="n" to avoid infeasible trend specification errors.
    for p in range(max_p + 1):
        for q in range(max_q + 1):
            try:
                fit = ARIMA(lp_arr, order=(p, 1, q), trend="n").fit()
                candidates.append({
                    "family": "ARIMA", "series": "log_price",
                    "order": (p, 1, q), "aic": float(fit.aic),
                    "bic": float(fit.bic), "fit": fit,
                })
            except Exception:
                continue

    if not candidates:
        raise RuntimeError("No fue posible ajustar modelos AR/MA/ARIMA.")
    return sorted(candidates, key=lambda x: x["aic"])


def fit_volatility_models(returns_pct: pd.Series):
    """Fit symmetric and asymmetric conditional-volatility models."""
    specs = [
        ("GARCH(1,1)", dict(vol="GARCH", p=1, o=0, q=1)),
        ("GJR-GARCH(1,1)", dict(vol="GARCH", p=1, o=1, q=1)),
        ("EGARCH(1,1)", dict(vol="EGARCH", p=1, o=0, q=1)),
    ]
    fitted = []
    for name, kwargs in specs:
        try:
            model = arch_model(
                returns_pct, mean="AR", lags=1, dist="t",
                rescale=False, **kwargs
            )
            result = model.fit(disp="off", show_warning=False)
            fitted.append((name, result))
        except Exception as exc:
            print(f"[AVISO] {name} no pudo estimarse: {exc}")
    if not fitted:
        raise RuntimeError("No se pudo estimar ningún modelo GARCH.")
    fitted.sort(key=lambda item: item[1].aic)
    return fitted


def diagnostics(best_arima, returns: pd.Series, garch_result) -> dict:
    resid = pd.Series(best_arima.resid).dropna()
    lb_lag = min(10, max(1, len(resid) // 5))
    lb = acorr_ljungbox(resid, lags=[lb_lag], return_df=True)
    arch_lm = het_arch(resid, nlags=min(10, max(1, len(resid) // 5)))
    std_resid = pd.Series(garch_result.std_resid).dropna()
    lb_std = acorr_ljungbox(
        std_resid, lags=[min(10, max(1, len(std_resid) // 5))],
        return_df=True
    )
    return {
        "ljung_box_arima_residual_pvalue": float(lb["lb_pvalue"].iloc[0]),
        "arch_lm_pvalue_on_arima_residuals": float(arch_lm[1]),
        "ljung_box_standardized_garch_residual_pvalue": float(lb_std["lb_pvalue"].iloc[0]),
    }


def walk_forward_backtest(returns: pd.Series, order: tuple,
                          test_days: int = 126, min_train: int = 500):
    """
    Expanding-window 1-day-ahead backtest.
    Refit at each test date; returns metrics and predictions.
    """
    n_test = min(test_days, max(0, len(returns) - min_train))
    if n_test < 20:
        return {"warning": "Datos insuficientes para backtesting robusto."}, pd.DataFrame()

    start = len(returns) - n_test
    rows = []
    for i in range(start, len(returns)):
        train = returns.iloc[:i].to_numpy()
        actual = float(returns.iloc[i])
        try:
            fit = ARIMA(train, order=order, trend="c" if order[1] == 0 else "n").fit()
            pred = float(np.asarray(fit.forecast(steps=1))[0])
        except Exception:
            pred = 0.0
        rows.append({
            "date": returns.index[i],
            "actual_return": actual,
            "predicted_return": pred,
            "actual_direction": int(actual > 0),
            "predicted_direction": int(pred > 0),
        })

    bt = pd.DataFrame(rows).set_index("date")
    mae = mean_absolute_error(bt.actual_return, bt.predicted_return)
    rmse = np.sqrt(mean_squared_error(bt.actual_return, bt.predicted_return))
    direction = float((bt.actual_direction == bt.predicted_direction).mean())
    baseline_direction = float((bt.actual_direction == 1).mean())
    return {
        "test_observations": int(len(bt)),
        "mae_daily_log_return": float(mae),
        "rmse_daily_log_return": float(rmse),
        "directional_accuracy": direction,
        "buy_and_hold_up_day_rate": baseline_direction,
        "beats_up_day_baseline": bool(direction > baseline_direction),
    }, bt


def forecast_path(last_price: float, mean_forecast: np.ndarray,
                  variance_forecast: np.ndarray, dates: pd.DatetimeIndex):
    """Convert daily log-return forecasts into price path and approximate bands."""
    mu = np.asarray(mean_forecast, dtype=float).reshape(-1)
    var = np.maximum(np.asarray(variance_forecast, dtype=float).reshape(-1), 0)
    cumulative_mu = np.cumsum(mu)
    cumulative_var = np.cumsum(var)
    median = last_price * np.exp(cumulative_mu)
    # Approximate 95% lognormal interval; assumes forecast errors are conditionally normal.
    lower = last_price * np.exp(cumulative_mu - 1.96 * np.sqrt(cumulative_var))
    upper = last_price * np.exp(cumulative_mu + 1.96 * np.sqrt(cumulative_var))
    daily_up_prob = norm.cdf(np.divide(mu, np.sqrt(var),
                                       out=np.zeros_like(mu), where=var > 0))
    return pd.DataFrame({
        "forecast_log_return": mu,
        "forecast_daily_volatility": np.sqrt(var),
        "forecast_price": median,
        "lower_95": lower,
        "upper_95": upper,
        "model_implied_up_probability": daily_up_prob,
    }, index=dates)


def make_plots(prices, returns, forecast, output_dir: Path):
    plt.figure(figsize=(12, 5))
    plt.plot(prices.index, prices, label="SPY adjusted close")
    plt.plot(forecast.index, forecast["forecast_price"], marker="o",
             label="Forecast median")
    plt.fill_between(forecast.index, forecast.lower_95, forecast.upper_95,
                     alpha=0.2, label="Approx. 95% interval")
    plt.title("SPY: historical price and ARIMA-GARCH forecast")
    plt.xlabel("Date")
    plt.ylabel("USD")
    plt.legend()
    plt.tight_layout()
    plt.savefig(output_dir / "spy_forecast.png", dpi=160)
    plt.close()

    plt.figure(figsize=(12, 4))
    plt.plot(returns.index, returns * 100, linewidth=0.7)
    plt.axhline(0, linewidth=0.8)
    plt.title("SPY daily log returns (%)")
    plt.tight_layout()
    plt.savefig(output_dir / "spy_returns.png", dpi=160)
    plt.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--ticker", default="SPY")
    parser.add_argument("--period", default="5y")
    parser.add_argument("--horizon", type=int, default=5)
    parser.add_argument("--backtest-days", type=int, default=126)
    parser.add_argument("--output", default="spy_results")
    args = parser.parse_args()

    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    print(f"\nDescargando {args.ticker} ({args.period})...")
    data = download_data(args.ticker, args.period)
    prices = data["Close"].astype(float).dropna()
    log_price = np.log(prices)
    returns = log_price.diff().dropna()
    returns.name = "log_return"

    if len(returns) < 600:
        print("[AVISO] Menos de 600 rendimientos: interpretar parámetros con cautela.")

    print(f"Observaciones: {len(data)} | Desde {prices.index.min().date()} "
          f"hasta {prices.index.max().date()}")
    print(f"Último cierre ajustado: ${prices.iloc[-1]:.2f}")

    stat = stationarity_report(log_price, returns)
    print("\n=== ESTACIONARIEDAD ADF ===")
    print(json.dumps(stat, indent=2, ensure_ascii=False))

    print("\n=== SELECCIÓN AR / MA / ARMA / ARIMA POR AIC ===")
    candidates = fit_arima_grid(returns, log_price)
    table = pd.DataFrame([{
        "family": c["family"], "series": c["series"],
        "order": str(c["order"]), "AIC": c["aic"], "BIC": c["bic"]
    } for c in candidates])
    print(table.to_string(index=False))
    # Select return and price-level models separately: they model different series.
    return_candidates = [c for c in candidates if c["series"] == "log_returns"]
    price_candidates = [c for c in candidates if c["series"] == "log_price"]
    if not return_candidates or not price_candidates:
        raise RuntimeError("No se pudo seleccionar un modelo tanto para rendimientos como para log-precios.")
    best = min(return_candidates, key=lambda c: c["aic"])
    best_price = min(price_candidates, key=lambda c: c["aic"])
    best_fit = best["fit"]
    best_order = best["order"]
    print(f"\nMejor modelo para rendimientos por AIC: {best['family']} {best_order}")
    print(f"Mejor ARIMA para log-precios por AIC: {best_price['order']}")

    print("\n=== MODELOS DE VOLATILIDAD ===")
    returns_pct = returns * 100
    vol_models = fit_volatility_models(returns_pct)
    for name, result in vol_models:
        print(f"{name}: AIC={result.aic:.3f}, BIC={result.bic:.3f}")
    best_vol_name, best_vol = vol_models[0]
    print(f"Mejor modelo de volatilidad por AIC: {best_vol_name}")

    diag = diagnostics(best_fit, returns, best_vol)
    print("\n=== DIAGNÓSTICOS DE RESIDUOS ===")
    print(json.dumps(diag, indent=2, ensure_ascii=False))

    print("\n=== BACKTEST WALK-FORWARD ===")
    bt_metrics, bt = walk_forward_backtest(
        returns, best_order, test_days=args.backtest_days
    )
    print(json.dumps(bt_metrics, indent=2, ensure_ascii=False))
    if not bt.empty:
        bt.to_csv(output_dir / "walk_forward_predictions.csv")

    # Refit chosen mean model and chosen volatility model on all available observations.
    mean_full = ARIMA(
        returns.to_numpy(), order=best_order, trend="c"
    ).fit()
    return_fc = np.asarray(mean_full.forecast(steps=args.horizon), dtype=float)

    # Forecast the log-price level with the best ARIMA selected by AIC (trend="n" for d=1).
    price_full = ARIMA(
        log_price.to_numpy(), order=best_price["order"], trend="n"
    ).fit()
    log_price_fc = np.asarray(price_full.forecast(steps=args.horizon), dtype=float)

    # Refit GARCH-family specification on full sample for horizon variance forecast.
    if best_vol_name == "EGARCH(1,1)":
        vol_spec = dict(vol="EGARCH", p=1, o=0, q=1)
    elif best_vol_name == "GJR-GARCH(1,1)":
        vol_spec = dict(vol="GARCH", p=1, o=1, q=1)
    else:
        vol_spec = dict(vol="GARCH", p=1, o=0, q=1)

    vol_full = arch_model(
        returns_pct, mean="AR", lags=1, dist="t",
        rescale=False, **vol_spec
    ).fit(disp="off", show_warning=False)

    # EGARCH only supports analytical forecasts for horizon=1; use simulation for multi-step.
    if best_vol_name == "EGARCH(1,1)" and args.horizon > 1:
        vol_fc = vol_full.forecast(
            horizon=args.horizon, method="simulation", simulations=2000, reindex=False
        )
    else:
        vol_fc = vol_full.forecast(horizon=args.horizon, reindex=False)

    variance_pct2 = np.asarray(vol_fc.variance.iloc[-1], dtype=float)
    variance_log = variance_pct2 / 10000.0

    # Forecast horizon dates: next business days after last observation.
    dates = pd.bdate_range(prices.index[-1] + pd.offsets.BDay(1), periods=args.horizon)
    # Price median comes from ARIMA(log-price); GARCH supplies conditional risk bands.
    cumulative_var = np.cumsum(np.maximum(variance_log, 0))
    forecast_prices = np.exp(log_price_fc)
    forecast = pd.DataFrame({
        "forecast_log_return": return_fc,
        "forecast_daily_volatility": np.sqrt(np.maximum(variance_log, 0)),
        "forecast_price": forecast_prices,
        "lower_95": np.exp(log_price_fc - 1.96 * np.sqrt(cumulative_var)),
        "upper_95": np.exp(log_price_fc + 1.96 * np.sqrt(cumulative_var)),
        "model_implied_up_probability": norm.cdf(
            np.divide(return_fc, np.sqrt(np.maximum(variance_log, 0)),
                      out=np.zeros_like(return_fc),
                      where=np.maximum(variance_log, 0) > 0)
        ),
    }, index=dates)

    print("\n=== PRONÓSTICO ===")
    print(forecast.round(5).to_string())
    total_return = float(forecast.forecast_price.iloc[-1] / prices.iloc[-1] - 1)
    cumulative_vol = float(np.sqrt(variance_log.sum()))
    print(f"\nCambio central esperado a {args.horizon} sesiones: {total_return:+.2%}")
    print(f"Volatilidad acumulada estimada (raíz de varianzas): {cumulative_vol:.2%}")

    # Explicitly label probabilities as model-implied, not calibrated trading odds.
    direction_label = "ALCISTA" if total_return > 0 else (
        "BAJISTA" if total_return < 0 else "NEUTRAL"
    )
    print(f"Señal direccional del pronóstico central: {direction_label}")
    print("ADVERTENCIA: la señal no es una recomendación de inversión.")

    forecast.to_csv(output_dir / "forecast.csv")
    table.to_csv(output_dir / "model_comparison.csv", index=False)
    with open(output_dir / "diagnostics.json", "w", encoding="utf-8") as f:
        json.dump({
            "ticker": args.ticker,
            "period": args.period,
            "last_price": float(prices.iloc[-1]),
            "last_date": str(prices.index[-1].date()),
            "adf": stat,
            "best_return_model": {"family": best["family"], "order": best_order,
                                  "aic": best["aic"], "bic": best["bic"]},
            "best_price_arima": {"order": best_price["order"],
                                 "aic": best_price["aic"], "bic": best_price["bic"]},
            "best_volatility_model": best_vol_name,
            "diagnostics": diag,
            "backtest": bt_metrics,
            "forecast_direction": direction_label,
            "forecast_horizon_return": total_return,
        }, f, indent=2, ensure_ascii=False)

    make_plots(prices, returns, forecast, output_dir)
    print(f"\nResultados guardados en: {output_dir.resolve()}")
    print("Archivos: forecast.csv, model_comparison.csv, diagnostics.json, "
          "walk_forward_predictions.csv, spy_forecast.png, spy_returns.png")


if __name__ == "__main__":
    main()
