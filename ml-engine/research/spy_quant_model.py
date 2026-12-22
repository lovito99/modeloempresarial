#!/usr/bin/env python3
"""Estudio cuantitativo diario de SPY (u otro ticker) con AR / MA / ARIMA + GARCH.

Usa el mismo paquete `econometrics` que la API del simulador; este script solo añade la
descarga de Yahoo Finance, la exportación de tablas y los gráficos.

    cd ml-engine
    pip install -r research/requirements.txt
    python research/spy_quant_model.py --ticker SPY --period 5y --horizon 5 --backtest-days 126
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from econometrics.pipeline import run  # noqa: E402


def download(ticker: str, period: str) -> pd.Series:
    import yfinance as yf

    df = yf.download(ticker, period=period, interval="1d", auto_adjust=True,
                     progress=False, threads=False)
    if df.empty:
        raise RuntimeError("No se descargaron datos. Verifica la conexión y el ticker.")
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = df.columns.get_level_values(0)
    close = df["Close"].astype(float).dropna().sort_index()
    close.index = pd.to_datetime(close.index).tz_localize(None)
    return close


def plots(prices: pd.Series, forecast: pd.DataFrame, ticker: str, out: Path):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.figure(figsize=(12, 5))
    plt.plot(prices.index, prices, label=f"{ticker} cierre ajustado")
    plt.plot(forecast.index, forecast.price, marker="o", label="Pronóstico central")
    plt.fill_between(forecast.index, forecast.lower, forecast.upper, alpha=.2,
                     label="Intervalo aprox. 95%")
    plt.title(f"{ticker}: precio histórico y pronóstico ARIMA-GARCH")
    plt.ylabel("USD")
    plt.legend()
    plt.tight_layout()
    plt.savefig(out / "spy_forecast.png", dpi=160)
    plt.close()

    returns = np.log(prices).diff().dropna()
    plt.figure(figsize=(12, 4))
    plt.plot(returns.index, returns * 100, linewidth=.7)
    plt.axhline(0, linewidth=.8)
    plt.title(f"{ticker}: rendimientos logarítmicos diarios (%)")
    plt.tight_layout()
    plt.savefig(out / "spy_returns.png", dpi=160)
    plt.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--ticker", default="SPY")
    parser.add_argument("--period", default="5y")
    parser.add_argument("--horizon", type=int, default=5)
    parser.add_argument("--backtest-days", type=int, default=126)
    parser.add_argument("--refit", type=int, default=1,
                        help="Reestimar cada N sesiones del backtest (1 = cada día)")
    parser.add_argument("--max-order", type=int, default=3)
    parser.add_argument("--output", default=str(Path(__file__).parent / "spy_results"))
    args = parser.parse_args()

    out = Path(args.output)
    out.mkdir(parents=True, exist_ok=True)
    print(f"Descargando {args.ticker} ({args.period})…")
    prices = download(args.ticker, args.period)
    print(f"Observaciones: {len(prices)} · {prices.index[0].date()} a {prices.index[-1].date()}"
          f" · último cierre ${prices.iloc[-1]:.2f}")

    study = run(prices.to_numpy(), args.horizon, args.backtest_days, args.refit, args.max_order)
    bt = study.pop("backtest")
    fc = study.pop("forecast")
    dates = pd.bdate_range(prices.index[-1] + pd.offsets.BDay(1), periods=args.horizon)
    forecast = pd.DataFrame(fc, index=dates)
    table = pd.DataFrame(study["models"])

    print("\n=== Estacionariedad ADF ===")
    for name, row in study["stationarity"].items():
        print(f"{name}: estadístico {row['statistic']:.3f} · p={row['p_value']:.4f} · "
              f"{'estacionaria' if row['stationary'] else 'raíz unitaria'}")
    print("\n=== Modelos de media por AIC ===")
    print(table.head(10).to_string(index=False))
    print(f"\nSeleccionado: {study['selected']['family']} {tuple(study['selected']['order'])}")
    print(f"Volatilidad: {study['best_volatility']}")
    print("\n=== Diagnósticos (p-valores) ===")
    print(json.dumps(study["diagnostics"], indent=2))

    metrics = {}
    if bt:
        idx = prices.index[bt.pop("positions") + 1]
        pd.DataFrame({"actual_return": bt.pop("actual"), "predicted_return": bt.pop("predicted")},
                     index=pd.Index(idx, name="date")).to_csv(out / "walk_forward_predictions.csv")
        metrics = bt
        print("\n=== Backtest walk-forward ===")
        print(json.dumps(metrics, indent=2))

    print("\n=== Pronóstico ===")
    print(forecast.round(5).to_string())
    print(f"\nCambio central a {args.horizon} sesiones: {study['horizon_return']:+.2%} · "
          f"señal {study['direction']}")
    print("ADVERTENCIA: no es una recomendación de inversión.")

    forecast.to_csv(out / "forecast.csv", index_label="date")
    table.to_csv(out / "model_comparison.csv", index=False)
    with open(out / "diagnostics.json", "w", encoding="utf-8") as f:
        json.dump(dict(ticker=args.ticker, period=args.period,
                       last_date=str(prices.index[-1].date()), **study, backtest=metrics),
                  f, indent=2, ensure_ascii=False)
    plots(prices, forecast, args.ticker, out)
    print(f"\nResultados en {out.resolve()}")


if __name__ == "__main__":
    main()
