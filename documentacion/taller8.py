"""Taller 8. Pronósticos a una vela con el generador y el ARIMA de Angelo."""
from pathlib import Path
import sys

import numpy as np
import pandas as pd

BASE = Path(__file__).resolve().parent
MOTOR = BASE.parent / "ml-engine"
sys.path.insert(0, str(MOTOR))
from data_collection.market import BASE as PARES, candles
from econometrics import models

PAR = "EUR/USD"
CORTE = 1440
VENTANA = 12
PB = 10_000


def precios():
    # epoch = now congela el generador al inicio de la cuenta.
    series = {p: candles(p, 5, 0, 0, count=1800).set_index("time").close
              for p in PARES}
    datos = pd.DataFrame(series)
    assert (datos > 0).all().all() and (np.diff(datos.index) == 300).all()
    datos.index = pd.RangeIndex(1, len(datos) + 1, name="vela")
    return datos


def regresion(r, k):
    # Cada fila reúne k rendimientos anteriores al objetivo, del reciente al antiguo.
    x = np.lib.stride_tricks.sliding_window_view(r[:-1], k)[:, ::-1]
    X = np.column_stack((np.ones(len(x)), x))
    n = CORTE - 1 - k
    beta = np.linalg.lstsq(X[:n], r[k:k+n], rcond=None)[0]
    return beta, X[n:] @ beta


def exponencial(log_p):
    # Cada ventana termina en el cierre previo al objetivo.
    ventanas = np.lib.stride_tricks.sliding_window_view(log_p, VENTANA)
    datos = ventanas[CORTE-VENTANA:-1]
    j = np.arange(VENTANA)
    X = np.column_stack((np.ones(VENTANA), j))
    a_log, b = np.linalg.lstsq(X, datos.T, rcond=None)[0]
    pred = PB * (a_log + VENTANA * b - datos[:, -1])
    return np.exp(a_log), b, pred


def panel(R):
    # Matrices tiempo por par. Se quita la media de cada columna.
    x, y = R[:CORTE-2], R[1:CORTE-1]
    mx, my = x.mean(axis=0), y.mean(axis=0)
    xc, yc = x - mx, y - my
    beta = (xc * yc).sum() / (xc ** 2).sum()
    efectos = my - beta * mx
    return beta, efectos, efectos + beta * R[CORTE-2:-1]


def evaluar(datos):
    y = datos["Observado"]
    error = datos.drop(columns="Observado").rsub(y, axis=0)
    mse = (error ** 2).mean()
    return pd.DataFrame({"MAE": error.abs().mean(), "MSE": mse,
                         "RMSE": np.sqrt(mse), "R2": 1 - mse / y.var(ddof=0)})


def estudio(p):
    log_p = np.log(p[PAR].to_numpy())
    R = np.diff(np.log(p.to_numpy()), axis=0) * PB
    i = p.columns.get_loc(PAR)
    r = R[:, i]
    simple, f1 = regresion(r, 1)
    multiple, f2 = regresion(r, 3)
    media = pd.Series(r).rolling(3).mean().to_numpy()[CORTE-2:-1]

    escala = models.unit_scale(r[:CORTE-1] / PB)
    ajuste = models.fit(models.spec(1, 1, 0, escala), log_p[:CORTE])
    if not ajuste.mle_retvals["converged"]:
        raise RuntimeError("El ajuste ARIMA no convergió")
    phi = ajuste.arparams[0]
    arima = phi * r[CORTE-2:-1]

    a, b, exp = exponencial(log_p)
    beta, efectos, pred = panel(R)
    pronosticos = pd.DataFrame({
        "Observado": r[CORTE-1:], "Cero": 0., "Simple": f1,
        "Múltiple": f2, "Media móvil": media, "ARIMA": arima,
        "Exponencial": exp, "Panel": pred[:, i]
    }, index=p.index[CORTE:])
    coef = dict(simple=simple, multiple=multiple, phi=phi, a=a, b=b,
                beta=beta, efectos=efectos)
    return pronosticos, coef


def contraste_spy():
    archivo = MOTOR / "research/spy_results/walk_forward_predictions.csv"
    spy = pd.read_csv(archivo, index_col="date") * PB
    return pd.DataFrame({"Observado": spy.actual_return, "Cero": 0.,
                         "ARMA": spy.predicted_return})


if __name__ == "__main__":
    from graficos import graficar

    p = precios()
    datos, coef = estudio(p)
    spy = contraste_spy()
    salida = BASE / "resultados"
    salida.mkdir(exist_ok=True)
    datos.to_csv(salida / "pronosticos.csv")
    for nombre, muestra in [("eurusd", datos), ("spy", spy)]:
        tabla = evaluar(muestra)
        tabla.to_csv(salida / f"{nombre}.csv", index_label="modelo")
        print(nombre, tabla.round(5), sep="\n")
    graficar(p, datos, coef, spy, BASE / "figuras")
