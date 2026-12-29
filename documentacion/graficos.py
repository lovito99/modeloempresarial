"""Figuras del informe y del cuaderno. Todas las series proceden de taller8.py."""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.ticker import FuncFormatter, MaxNLocator
import numpy as np

AZUL, VERDE, ROJO = "#16385A", "#007D73", "#B74626"


def lienzo(y):
    fig, ax = plt.subplots(figsize=(7.2, 2.27), layout="constrained")
    ax.spines[:].set_visible(False)
    ax.set_axisbelow(True)
    ax.grid(axis="y", color="#DDE5EA", linewidth=.7)
    ax.tick_params(length=0, colors=AZUL, labelsize=9, pad=5)
    ax.set_ylabel(y, color=AZUL, fontsize=9)
    ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{v:g}".replace(".", ",")))
    return fig, ax


def guardar(fig, carpeta, nombre):
    fig.savefig(carpeta / f"{nombre}.png", dpi=260)
    plt.close(fig)


def graficar(p, d, c, spy, carpeta):
    carpeta.mkdir(exist_ok=True)
    t = d.index[0]
    serie = p["EUR/USD"]
    r = np.log(serie.loc[:t-1]).diff().dropna().values * 10000

    fig, ax = lienzo("Siguiente (pb)")
    ax.scatter(r[:-1], r[1:], s=7, alpha=.20, color=AZUL, edgecolors="none")
    x = np.array([r[:-1].min(), r[:-1].max()])
    ax.plot(x, c["simple"][0] + x*c["simple"][1], color=ROJO, lw=2)
    ax.set_xlabel("Rendimiento actual (pb)", fontsize=9)
    guardar(fig, carpeta, "simple")

    fig, ax = lienzo("Aporte (pb)")
    partes = c["multiple"] * np.r_[1, r[-3:][::-1]]
    valores = np.r_[partes, partes.sum()]
    ax.bar(["Constante", "Vela 1440", "Vela 1439", "Vela 1438", "Pronóstico"],
           valores, color=[ROJO, VERDE, VERDE, VERDE, AZUL], width=.54)
    ax.axhline(0, lw=.7, color=AZUL)
    ax.set_ylim(-.28, 1.34)
    for i, v in enumerate(valores):
        ax.text(i, v+.05 if v>0 else v-.13, f"{v:.3f}".replace(".", ","),
                color=AZUL, ha="center", fontsize=9)
    guardar(fig, carpeta, "multiple")

    for nombre, modelo in [("movil", "Media móvil"), ("arima", "ARIMA")]:
        fig, ax = lienzo("Rendimiento (pb)")
        tramo = d.iloc[:30]
        ax.plot(tramo.index, tramo.Observado, ".-", color=AZUL, label="Observado")
        ax.plot(tramo.index, tramo[modelo], "s--", ms=3, color=ROJO, label=modelo)
        ax.xaxis.set_major_locator(MaxNLocator(integer=True, nbins=8))
        ax.set_xlabel("Vela de EUR/USD", fontsize=9)
        ax.legend(loc="lower center", bbox_to_anchor=(.5, 1), ncol=2, frameon=False, fontsize=9)
        guardar(fig, carpeta, nombre)

    fig, ax = lienzo("USD por EUR")
    j = np.arange(13)
    ax.plot(j, serie.loc[t-12:t], ".-", color=AZUL, label="Cierre")
    curva = c["a"][0] * np.exp(c["b"][0] * j)
    ax.plot(j, curva, "--", color=ROJO, label="Ajuste exponencial")
    ax.scatter(12, curva[-1], color=ROJO, marker="D", label="Pronóstico")
    ax.set_xticks(j, j+t-12)
    ax.yaxis.set_major_formatter(FuncFormatter(lambda v, _: f"{v:.4f}".replace(".", ",")))
    ax.legend(frameon=False, fontsize=9, loc="upper left")
    guardar(fig, carpeta, "exponencial")

    fig, ax = lienzo("Rendimiento (pb)")
    x = np.arange(len(p.columns))
    prev = np.log(p).diff().loc[t-1]*10000
    ax.bar(x-.16, c["efectos"] + c["beta"]*prev, width=.32, label="Panel", color=VERDE)
    ax.bar(x+.16, np.log(p).diff().loc[t]*10000, width=.32, label="Observado", color=AZUL)
    ax.set_xticks(x, p.columns)
    ax.axhline(0, lw=.7, color=AZUL)
    ax.legend(ncol=2, frameon=False, fontsize=9, loc="upper left")
    guardar(fig, carpeta, "panel")

    fig, ax = lienzo("Rendimiento (pb)")
    x = np.arange(len(spy))
    ax.plot(x, spy.Observado, lw=1.15, color=AZUL, label="Observado")
    ax.plot(x, spy.ARMA, lw=1.25, color=ROJO, label="ARMA(3,3)")
    ticks = [0, 25, 50, 75, 100, 125]
    ax.set_xticks(ticks, [spy.index[i][8:] + "/" +
                           spy.index[i][5:7] for i in ticks])
    ax.set_xlabel("Sesiones de SPY en 2026 (día/mes)", fontsize=9)
    ax.legend(ncol=2, frameon=False, fontsize=9, loc="upper left")
    guardar(fig, carpeta, "spy")
