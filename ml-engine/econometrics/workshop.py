"""Modelos del Taller 8 compartidos por el informe y las simulaciones de Deriv."""
import numpy as np
import pandas as pd

from econometrics import models

VENTANA = 12
PB = 10_000


def regresion(r, k, corte):
    # Cada fila reúne k rendimientos anteriores al objetivo, del reciente al antiguo.
    x = np.lib.stride_tricks.sliding_window_view(r[:-1], k)[:, ::-1]
    X = np.column_stack((np.ones(len(x)), x))
    n = corte - 1 - k
    beta = np.linalg.lstsq(X[:n], r[k:k+n], rcond=None)[0]
    return beta, X[n:] @ beta


def exponencial(log_p, corte):
    # Cada ventana termina en el cierre previo al objetivo.
    ventanas = np.lib.stride_tricks.sliding_window_view(log_p, VENTANA)
    datos = ventanas[corte-VENTANA:-1]
    j = np.arange(VENTANA)
    X = np.column_stack((np.ones(VENTANA), j))
    a_log, b = np.linalg.lstsq(X, datos.T, rcond=None)[0]
    pred = PB * (a_log + VENTANA * b - datos[:, -1])
    return np.exp(a_log), b, pred


def panel(R, corte):
    # Matrices tiempo por par. Se quita la media de cada columna.
    x, y = R[:corte-2], R[1:corte-1]
    mx, my = x.mean(axis=0), y.mean(axis=0)
    xc, yc = x - mx, y - my
    beta = (xc * yc).sum() / (xc ** 2).sum()
    efectos = my - beta * mx
    return beta, efectos, efectos + beta * R[corte-2:-1]


def evaluar(datos):
    y = datos["Observado"]
    error = datos.drop(columns="Observado").rsub(y, axis=0)
    mse = (error ** 2).mean()
    return pd.DataFrame({"MAE": error.abs().mean(), "MSE": mse,
                         "RMSE": np.sqrt(mse), "R2": 1 - mse / y.var(ddof=0)})


def estudio(p, par, corte):
    log_p = np.log(p[par].to_numpy())
    R = np.diff(np.log(p.to_numpy()), axis=0) * PB
    i = p.columns.get_loc(par)
    r = R[:, i]
    simple, f1 = regresion(r, 1, corte)
    multiple, f2 = regresion(r, 3, corte)
    media = pd.Series(r).rolling(3).mean().to_numpy()[corte-2:-1]

    escala = models.unit_scale(r[:corte-1] / PB)
    ajuste = models.fit(models.spec(1, 1, 0, escala), log_p[:corte])
    if not ajuste.mle_retvals["converged"]:
        raise RuntimeError("El ajuste ARIMA no convergió")
    phi = ajuste.arparams[0]
    arima = phi * r[corte-2:-1]

    a, b, exp = exponencial(log_p, corte)
    beta, efectos, pred = panel(R, corte)
    pronosticos = pd.DataFrame({
        "Observado": r[corte-1:], "Cero": 0., "Simple": f1,
        "Múltiple": f2, "Media móvil": media, "ARIMA": arima,
        "Exponencial": exp, "Panel": pred[:, i]
    }, index=p.index[corte:])
    coef = dict(simple=simple, multiple=multiple, phi=phi, a=a, b=b,
                beta=beta, efectos=efectos)
    return pronosticos, coef


def simulate(prices, symbol, period, stake, payout):
    """One hypothetical trade per nonzero prediction. Index = opening time in UTC."""
    cut = len(prices) * 4 // 5
    if prices[symbol].iloc[:cut].nunique() < 2:
        raise ValueError("El activo no tiene variación en el entrenamiento")
    predictions, _ = estudio(prices, symbol, cut)
    # Skip test windows spanning a weekend, a suspension or a missing quote.
    span = prices.index.to_series().diff(VENTANA)
    valid = span.loc[predictions.index] == VENTANA * period * 60
    predictions = predictions.loc[valid]
    if len(predictions) < 20 or predictions.Observado.nunique() < 2:
        raise ValueError("Faltan velas consecutivas para evaluar ese intervalo")
    metrics = evaluar(predictions)
    if not np.isfinite(metrics.to_numpy()).all():
        raise ValueError("No se pudieron calcular métricas finitas")
    rows = []
    for name, values in metrics.iterrows():
        forecast = predictions[name]
        count = int((forecast != 0).sum())
        wins = int((forecast * predictions.Observado > 0).sum())
        rows.append(dict(name=name, trades=count, wins=wins,
                         net=round(stake * (wins*payout - (count-wins)), 2), **values.to_dict()))
    return dict(training=cut, tested=len(predictions), skipped=len(valid)-len(predictions),
                metrics=rows, predictions=predictions.rename_axis("time").reset_index().to_dict("records"))
