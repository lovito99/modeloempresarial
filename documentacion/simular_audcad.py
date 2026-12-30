"""Reproduce 200 pruebas. Con --api también las ejecuta y guarda en el historial DEMO."""
import argparse
import json
from datetime import datetime
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo
import sys

import numpy as np
import pandas as pd

BASE = Path(__file__).resolve().parent
OUT = BASE / "resultados" / "audcad_200"
sys.path.insert(0, str(BASE.parent / "ml-engine"))
from econometrics.workshop import simulate

PAR = "frxAUDCAD"
AJUSTE, PRUEBA, TOTAL = 320, 80, 200
PAGOS = [78, 80, 82, 86, 88]


def hora(ts):
    return datetime.fromtimestamp(ts, ZoneInfo("America/Lima")).strftime("%Y-%m-%d %H:%M")


def verificar_api(escenario, bloque, resultado):
    datos = dict(symbol=PAR, period=15, stake=1, payout=0.82, scenario=escenario,
                 times=bloque.index.tolist(), closes=bloque.to_dict(orient="list"))
    solicitud = Request("http://127.0.0.1:3000/api/deriv/simulations/replay",
                        json.dumps(datos).encode(), {"Content-Type": "application/json"})
    with urlopen(solicitud, timeout=90) as respuesta:
        guardado = json.load(respuesta)
    assert guardado["scenario"] == escenario and guardado["test_ts"] == bloque.index[AJUSTE]
    assert all(guardado[k] == resultado[k] for k in ("tested", "skipped", "training"))
    def totales(prueba):
        return {m["name"]: (m["trades"], m["wins"], m["net"]) for m in prueba["metrics"]}
    assert totales(guardado) == totales(resultado), f"Resultados distintos en escenario {escenario}"
    if escenario % 25 == 0 or escenario == 1:
        print(f"API verificada {escenario}/{TOTAL} · ID {guardado['id']}", flush=True)


def ejecutar(api=False):
    precios = pd.read_csv(OUT / "cierres.csv", index_col=0)
    assert len(precios) == AJUSTE + TOTAL * PRUEBA
    tiempos = precios.index.to_numpy()
    assert (np.diff(tiempos) > 0).all() and (tiempos % 900 == 0).all()
    assert (precios > 0).all().all() and np.isfinite(precios.values).all()
    filas, detalle, anteriores = [], [], set()
    for i in range(TOTAL):
        inicio = i * PRUEBA
        bloque = precios.iloc[inicio:inicio + AJUSTE + PRUEBA]
        resultado = simulate(bloque, PAR, 15, 1, 0.82)
        assert isinstance(resultado["tested"], int) and isinstance(resultado["skipped"], int)
        assert isinstance(resultado["metrics"], list) and isinstance(resultado["predictions"], list)
        pred = pd.DataFrame(resultado["predictions"]).set_index("time")
        assert not anteriores.intersection(pred.index)
        anteriores.update(pred.index)
        assert resultado["tested"] + resultado["skipped"] == PRUEBA
        assert pred.index.isin(bloque.index[AJUSTE:]).all()
        assert (bloque.index.to_series().diff(12).loc[pred.index] == 12 * 900).all()
        if api:
            verificar_api(i + 1, bloque, resultado)
        real = pred.Observado
        cambio = 100 * np.expm1(real.sum() / 10000)
        tendencia = "Alcista" if cambio > 0.10 else "Bajista" if cambio < -0.10 else "Lateral"
        fila = dict(escenario=i+1, inicio_lima=hora(bloque.index[AJUSTE]),
                    fin_lima=hora(bloque.index[-1]+900), entorno=tendencia,
                    cambio_pct=round(cambio, 5), volatilidad_pb=round(real.std(), 5),
                    evaluadas=len(pred), omitidas=resultado["skipped"])
        for m in resultado["metrics"]:
            nombre = m["name"]
            if nombre == "Cero":
                assert m["trades"] == 0 and m["net"] == 0
                continue
            senal = pred[nombre]
            sube, baja = senal > 0, senal < 0
            ganadas = (sube & (real > 0)) | (baja & (real < 0))
            n, g = int((sube | baja).sum()), int(ganadas.sum())
            assert (n, g, m["net"]) == (m["trades"], m["wins"], (182*g-100*n)/100)
            fila[nombre] = m["net"]
            detalle.append(dict(**fila_base(fila), modelo=nombre, operaciones=n, aciertos=g,
                                perdidas=n-g, acierto_pct=round(100*g/n, 4) if n else None,
                                subidas=int(sube.sum()), aciertos_subida=int((ganadas & sube).sum()),
                                bajadas=int(baja.sum()), aciertos_bajada=int((ganadas & baja).sum()),
                                neto_usd=m["net"], mae_pb=m["MAE"], rmse_pb=m["RMSE"]))
        filas.append(fila)

    escenarios, modelos = pd.DataFrame(filas), pd.DataFrame(detalle)
    assert len(anteriores) == escenarios.evaluadas.sum()
    assert len(modelos) == TOTAL * 6
    assert np.all(modelos.groupby("modelo").size().to_numpy() == TOTAL)
    resumen = []
    for modelo, serie in modelos.groupby("modelo"):
        n, g = serie.operaciones.sum(), serie.aciertos.sum()
        netos = {f"neto_{p}_usd": ((100+p)*g-100*n)/100 for p in PAGOS}
        assert np.isclose(serie.neto_usd.sum(), netos["neto_82_usd"])
        resumen.append(dict(modelo=modelo, operaciones=n, aciertos=g, acierto_pct=100*g/n,
                            positivos=(serie.neto_usd>0).sum(), negativos=(serie.neto_usd<0).sum(),
                            neutros=(serie.neto_usd==0).sum(), **netos))
    tabla = pd.DataFrame(resumen).sort_values("neto_82_usd", ascending=False)
    for nombre, datos in [("escenarios", escenarios), ("modelos", modelos), ("resumen", tabla)]:
        datos.to_csv(OUT / f"{nombre}.csv", index=False, encoding="utf-8-sig", float_format="%.8g")
    print(escenarios.iloc[0].inicio_lima, escenarios.iloc[-1].fin_lima)
    print(escenarios.groupby("entorno").evaluadas.agg(["count", "sum"]))
    print(tabla.to_string(index=False))


def fila_base(fila):
    return {k: fila[k] for k in ("escenario", "inicio_lima", "fin_lima", "entorno")}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", action="store_true", help="Guardar y comprobar las pruebas en Angelo")
    ejecutar(parser.parse_args().api)
