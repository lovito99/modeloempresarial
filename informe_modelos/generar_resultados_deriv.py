"""Exporta el corte direccional guardado en PostgreSQL y su figura para el informe."""

from __future__ import annotations

import csv
import io
import json
import subprocess
from pathlib import Path

import matplotlib.pyplot as plt


ROOT = Path(__file__).resolve().parent
SIMULATION_ID = 2
QUERY = r"""
COPY (
  WITH p AS (
    SELECT row_number() OVER (ORDER BY (x->>'time')::bigint) AS seq,
           x, (x->>'ARIMA')::double precision AS forecast,
           (x->>'Observado')::double precision AS observed
    FROM deriv_simulations d
    CROSS JOIN LATERAL jsonb_array_elements(d.predictions) x
    WHERE d.id = 2
  ), directional AS (
    SELECT seq, to_timestamp((x->>'time')::bigint) AT TIME ZONE 'UTC' AS time_utc,
           CASE WHEN forecast > 0 THEN 'subida' ELSE 'bajada' END AS direction,
           forecast, observed,
           (sign(forecast) = sign(observed)) AS won,
           CASE WHEN sign(forecast) = sign(observed) THEN 0.8 ELSE -1.0 END AS pnl_usd,
           row_number() OVER (
             PARTITION BY CASE WHEN forecast > 0 THEN 'subida' ELSE 'bajada' END
             ORDER BY seq
           ) AS pick
    FROM p WHERE forecast <> 0
  )
  SELECT time_utc, direction, forecast, observed, won, pnl_usd
  FROM directional WHERE pick <= 100
  ORDER BY direction, time_utc
) TO STDOUT WITH (FORMAT CSV, HEADER TRUE)
"""


def main() -> None:
    result = subprocess.run(
        [
            "docker", "compose", "exec", "-T", "database", "psql", "-U", "postgres",
            "-d", "quantia", "-c", QUERY,
        ],
        cwd=ROOT.parent,
        check=True,
        capture_output=True,
        text=True,
        encoding="utf-8",
    )
    rows = list(csv.DictReader(io.StringIO(result.stdout)))
    if len(rows) != 200:
        raise SystemExit(f"Se esperaban 200 observaciones direccionales y se encontraron {len(rows)}")
    counts = {direction: sum(row["direction"] == direction for row in rows) for direction in ("subida", "bajada")}
    if counts != {"subida": 100, "bajada": 100}:
        raise SystemExit(f"Muestra desequilibrada: {counts}")

    csv_path = ROOT / "simulaciones_direccionales_deriv.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=rows[0].keys())
        writer.writeheader()
        writer.writerows(rows)

    summary = {}
    for direction in ("subida", "bajada"):
        sample = [row for row in rows if row["direction"] == direction]
        wins = sum(row["won"] == "t" for row in sample)
        net = sum(float(row["pnl_usd"]) for row in sample)
        summary[direction] = {
            "n": len(sample),
            "wins": wins,
            "losses": len(sample) - wins,
            "hit_rate_pct": round(wins / len(sample) * 100, 2),
            "net_usd": round(net, 2),
            "breakeven_payout_ratio": round((len(sample) - wins) / wins, 4),
        }
    (ROOT / "resultados_deriv.json").write_text(
        json.dumps({"simulation_id": SIMULATION_ID, "model": "ARIMA", "stake_usd": 1,
                    "payout_ratio": 0.8, "directions": summary}, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )

    fig, axes = plt.subplots(1, 2, figsize=(10.5, 4.2), gridspec_kw={"width_ratios": [1, 1.2]})
    labels = ["Subida\n(CALL / BUY)", "Bajada\n(PUT / SELL)"]
    rates = [summary["subida"]["hit_rate_pct"], summary["bajada"]["hit_rate_pct"]]
    bars = axes[0].bar(labels, rates, color=["#168a72", "#dc5c51"], width=0.58)
    axes[0].axhline(100 / 1.8, color="#313b52", linestyle="--", linewidth=1.3,
                    label="Equilibrio con pago 0,8: 55,56 %")
    axes[0].set_ylim(0, 70)
    axes[0].set_ylabel("Acierto direccional (%)")
    axes[0].set_title("Acierto en 100 señales por dirección")
    axes[0].legend(frameon=False, fontsize=8, loc="upper right")
    axes[0].grid(axis="y", alpha=0.22)
    for bar, rate in zip(bars, rates):
        axes[0].text(bar.get_x() + bar.get_width()/2, rate + 1.2, f"{rate:.0f}%", ha="center", fontsize=10)

    for direction, color, label in (("subida", "#168a72", "Subida"), ("bajada", "#dc5c51", "Bajada")):
        sample = [row for row in rows if row["direction"] == direction]
        cumulative = []
        running = 0.0
        for row in sample:
            running += float(row["pnl_usd"])
            cumulative.append(running)
        axes[1].plot(range(1, 101), cumulative, color=color, linewidth=1.7, label=label)
    axes[1].axhline(0, color="#313b52", linewidth=0.8)
    axes[1].set_xlabel("Señales históricas (orden cronológico)")
    axes[1].set_ylabel("P&L hipotético acumulado (USD)")
    axes[1].set_title("Resultado acumulado; USD 1 por operación")
    axes[1].legend(frameon=False)
    axes[1].grid(alpha=0.22)
    fig.suptitle("Deriv DEMO · frxEURUSD · velas de 1 minuto · ARIMA", fontsize=12, fontweight="bold")
    fig.tight_layout()
    fig.savefig(ROOT / "figuras" / "deriv_direcciones.png", dpi=200, bbox_inches="tight")
    plt.close(fig)
    print(json.dumps({"csv": str(csv_path), "rows": len(rows), "summary": summary}, ensure_ascii=False))


if __name__ == "__main__":
    main()
