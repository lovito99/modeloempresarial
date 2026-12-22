"""Genera las figuras del informe usando los CSV del estudio SPY."""
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "ml-engine" / "research" / "spy_results"
OUT = Path(__file__).resolve().parent / "figuras"
OUT.mkdir(exist_ok=True)
plt.rcParams.update({"font.size": 10, "axes.titlesize": 12, "figure.dpi": 150})

bt = pd.read_csv(DATA / "walk_forward_predictions.csv", parse_dates=["date"])
fc = pd.read_csv(DATA / "forecast.csv", parse_dates=["date"])
bt["actual_pct"] = 100 * bt.actual_return
bt["predicted_pct"] = 100 * bt.predicted_return
bt["error_pct"] = bt.actual_pct - bt.predicted_pct

fig, ax = plt.subplots(figsize=(10, 4.4))
ax.plot(bt.date, bt.actual_pct, lw=1, color="#2364AA", label="Realizado")
ax.plot(bt.date, bt.predicted_pct, lw=1, color="#E07A1F", alpha=.9, label="Pronosticado")
ax.axhline(0, color="#555", lw=.7)
ax.set(title="Rendimientos diarios: observado y pronosticado", ylabel="Rendimiento logarítmico (%)", xlabel="Fecha")
ax.legend(ncol=2, frameon=False)
ax.grid(alpha=.2)
fig.tight_layout(); fig.savefig(OUT / "serie_pronosticos.png", bbox_inches="tight"); plt.close(fig)

fig, ax = plt.subplots(figsize=(6.5, 5.3))
ax.scatter(bt.actual_pct, bt.predicted_pct, s=19, alpha=.55, color="#2364AA", edgecolors="none")
lo = min(bt.actual_pct.min(), bt.predicted_pct.min()); hi = max(bt.actual_pct.max(), bt.predicted_pct.max())
ax.plot([lo, hi], [lo, hi], "--", color="#B23A48", lw=1.3, label="Pronóstico perfecto")
ax.axhline(0, color="#777", lw=.6); ax.axvline(0, color="#777", lw=.6)
ax.set(title="Dispersión entre rendimiento real y pronosticado", xlabel="Realizado (%)", ylabel="Pronosticado (%)")
ax.legend(frameon=False); ax.grid(alpha=.2)
fig.tight_layout(); fig.savefig(OUT / "dispersion.png", bbox_inches="tight"); plt.close(fig)

fig, ax = plt.subplots(figsize=(8, 4.5))
ax.hist(bt.error_pct, bins=18, color="#4C956C", alpha=.85, edgecolor="white")
ax.axvline(0, color="#333", lw=1, label="Error cero")
ax.axvline(bt.error_pct.mean(), color="#B23A48", ls="--", lw=1.4,
           label=f"Error medio = {bt.error_pct.mean():.3f}%")
ax.set(title="Distribución de errores (realizado − pronosticado)", xlabel="Error diario (%)", ylabel="Número de sesiones")
ax.legend(frameon=False); ax.grid(axis="y", alpha=.2)
fig.tight_layout(); fig.savefig(OUT / "distribucion_errores.png", bbox_inches="tight"); plt.close(fig)

fig, ax = plt.subplots(figsize=(8, 4.5))
x = np.arange(len(fc))
ax.fill_between(x, fc.lower, fc.upper, color="#7FB3D5", alpha=.35, label="Banda aproximada 95%")
ax.plot(x, fc.price, marker="o", color="#2364AA", label="Precio central previsto")
ax.axhline(725.8800048828125, color="#E07A1F", ls="--", label="Último cierre observado")
ax.set_xticks(x, [d.strftime("%d/%m") for d in fc.date])
ax.set(title="Pronóstico de precio SPY a cinco sesiones", xlabel="Fecha prevista", ylabel="Precio (USD)")
ax.legend(frameon=False); ax.grid(alpha=.2)
fig.tight_layout(); fig.savefig(OUT / "pronostico_intervalo.png", bbox_inches="tight"); plt.close(fig)

print(f"Figuras guardadas en {OUT}")
