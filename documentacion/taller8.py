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
from econometrics.workshop import PB, evaluar, estudio as comparar

PAR = "EUR/USD"
CORTE = 1440


def precios():
    # epoch = now congela el generador al inicio de la cuenta.
    series = {p: candles(p, 5, 0, 0, count=1800).set_index("time").close
              for p in PARES}
    datos = pd.DataFrame(series)
    assert (datos > 0).all().all() and (np.diff(datos.index) == 300).all()
    datos.index = pd.RangeIndex(1, len(datos) + 1, name="vela")
    return datos


def estudio(p):
    return comparar(p, PAR, CORTE)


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
