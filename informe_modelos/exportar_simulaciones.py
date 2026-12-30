"""Regenera únicamente los cuadros del corte 1–204, en modo de solo lectura."""
import csv
import json
import math
import subprocess
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

HERE = Path(__file__).resolve().parent
LIMA = ZoneInfo("America/Lima")
MODELOS = ["Simple", "Múltiple", "Media móvil", "ARIMA", "Exponencial", "Panel"]
TENDENCIAS = ["Alcista", "Bajista", "Lateral"]


def leer():
    sql = """BEGIN READ ONLY;
        SELECT json_build_object('id',id,'symbol',symbol,'period',period,'symbols',symbols,
            'stake',stake,'payout',payout,'training',training,'tested',tested,'skipped',skipped,
            'first_ts',first_ts,'test_ts',test_ts,'last_ts',last_ts,'change_pct',change_pct,
            'scenario',scenario,'metrics',metrics,'predictions',predictions)
        FROM deriv_simulations WHERE id BETWEEN 1 AND 204 ORDER BY id;
        COMMIT;"""
    cmd = ["docker", "compose", "-p", "quantia-dev", "-f", "docker-compose.yml",
           "-f", "docker-compose.dev.yml", "exec", "-T", "database",
           "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d", "quantia", "-c", sql]
    data = subprocess.check_output(cmd, cwd=HERE.parent, encoding="utf8")
    return [json.loads(line) for line in data.splitlines()]


def exigir(ok, mensaje):
    if not ok:
        raise ValueError(mensaje)


def verificar(filas):
    exigir([s["id"] for s in filas] == list(range(1, 205)), "Corte incompleto")
    instantes = set()
    archivo = HERE.parent / "documentacion/resultados/audcad_200/cierres.csv"
    with archivo.open(encoding="utf-8-sig") as f:
        precios = [(int(r["apertura_utc_epoch"]), float(r["frxAUDCAD"])) for r in csv.DictReader(f)]
    exigir(len(precios) == 16320, "Se esperaba el archivo de 16 320 aperturas")
    for s in filas:
        sid = s["id"]
        pred = s.pop("predictions")
        tiempos = [p["time"] for p in pred]
        exigir(len(pred) == s["tested"] and tiempos == sorted(set(tiempos)) and
               s["first_ts"] < tiempos[0] <= tiempos[-1] <= s["last_ts"], f"Fechas ID {sid}")
        if sid <= 4:
            exigir((s["symbol"], s["period"], s["training"], s["tested"], s["payout"]) ==
                   ("frxEURUSD" if sid < 4 else "R_100", 1 if sid < 3 else 5, 1440, 360, .8),
                   f"Prueba inicial distinta ID {sid}")
        else:
            exigir(s["symbol"] == "frxAUDCAD" and s["period"] == 15 and s["payout"] == .82
                   and s["symbols"] == ["frxAUDCAD", "frxEURUSD", "frxGBPUSD", "frxUSDJPY"]
                   and s["scenario"] == sid - 4 and s["training"] == 320
                   and s["tested"] + s["skipped"] == 80 and s["test_ts"] <= tiempos[0],
                   f"Parámetros ID {sid}")
            exigir(instantes.isdisjoint(tiempos), f"Pruebas superpuestas ID {sid}")
            instantes.update(tiempos)
            inicio = (s["scenario"] - 1) * 80
            bloque = precios[inicio:inicio + 400]
            exigir([bloque[j][0] for j in (0, 320, 399)] ==
                   [s["first_ts"], s["test_ts"], s["last_ts"]], f"Ventana ID {sid}")
            validas = [j for j in range(320, 400) if bloque[j][0] - bloque[j-12][0] == 12 * 900]
            exigir(tiempos == [bloque[j][0] for j in validas], f"Continuidad ID {sid}")
            for j, p in zip(validas, pred):
                observado = 10000 * math.log(bloque[j][1] / bloque[j-1][1])
                exigir(math.isclose(observado, p["Observado"], abs_tol=1e-8), f"Cierre ID {sid}")
            cambio = 100 * math.expm1(sum(p["Observado"] for p in pred) / 10000)
            exigir(math.isclose(cambio, s["change_pct"], abs_tol=1e-9), f"Cambio ID {sid}")
            s["mov"] = "Alcista" if cambio > .1 else "Bajista" if cambio < -.1 else "Lateral"
        exigir(s["stake"] == 1, f"Importe ID {sid}")
        s["metrics"] = {m["name"]: m for m in s["metrics"]}
        for nombre in MODELOS + ["Cero"]:
            m = s["metrics"][nombre]
            n = sum(p[nombre] != 0 for p in pred)
            w = sum(p[nombre] * p["Observado"] > 0 for p in pred)
            m["subidas"] = sum(p[nombre] > 0 for p in pred)
            m["correctas"] = sum(p[nombre] > 0 and p["Observado"] > 0 for p in pred)
            err = [p["Observado"] - p[nombre] for p in pred]
            mae = sum(map(abs, err)) / len(err)
            mse = sum(e*e for e in err) / len(err)
            exigir((n, w, round(w*s["payout"] - (n-w), 2)) == (m["trades"], m["wins"], m["net"])
                   and math.isclose(mae, m["MAE"]) and math.isclose(mse, m["MSE"]),
                   f"Métricas ID {sid}, {nombre}")
    exigir(len(instantes) == 15592, "Revisar el texto del informe antes de cambiar el corte")
    print("AUD/CAD", fecha(min(instantes)), fecha(max(instantes)), len(instantes))


def fecha(t):
    return datetime.fromtimestamp(t, LIMA).strftime("%d/%m %H:%M")


def num(v):
    return f"{v:.2f}".replace(".", ",")


def fila(*valores):
    return " & ".join(map(str, valores)) + r" \\"


def netos(grupo):
    return [num(sum(s["metrics"][n]["net"] for s in grupo)) for n in MODELOS]


def tablas(inicial, lote):
    lineas = ["% Generado por exportar_simulaciones.py. No editar."]
    def cuadro(nombre, cuerpo):
        lineas.extend([r"\newcommand{\%s}{%%" % nombre, *cuerpo, "}"])
    cuadro("PruebasPrevias", [
        fila(s["id"], "EUR/USD" if s["id"] < 4 else r"R\_100", s["period"],
             fecha(s["last_ts"] + 60 * s["period"]), *netos([s])) for s in inicial])
    grupos = [[s for s in lote if s["mov"] == t] for t in TENDENCIAS]
    cuadro("PorMovimiento", [
        fila(t, len(g), sum(s["tested"] for s in g), *netos(g))
        for t, g in zip(TENDENCIAS, grupos)])
    res = []
    direcciones = []
    for n in MODELOS + ["Cero"]:
        ms = [s["metrics"][n] for s in lote]
        total = sum(s["tested"] for s in lote)
        def media(k):
            return sum(m[k]*s["tested"] for m, s in zip(ms, lote)) / total
        trades = sum(m["trades"] for m in ms)
        wins = sum(m["wins"] for m in ms)
        if trades:
            up = sum(m["subidas"] for m in ms)
            ok = sum(m["correctas"] for m in ms)
            down, good = trades - up, wins - ok
            direcciones.append(fila(n, up, ok, num(100*ok/up), down, good,
                                    num(100*good/down), total-trades))
        res.append(fila(n, trades, wins, num(100*wins/trades) if trades else "---",
                        num(media("MAE")), num(math.sqrt(media("MSE"))),
                        sum(m["net"] > 0 for m in ms), num(sum(m["net"] for m in ms))))
    cuadro("PorModelo", res)
    cuadro("PorDireccion", direcciones)
    (HERE/"tablas_deriv.tex").write_text("\n".join(lineas)+"\n", encoding="utf8")
    anexo = [lineas[0]]
    for i in range(0, len(lote), 40):
        anexo.append(r"\Bloque{%d}{%d}{%%" % (i+1, i+40))
        for s in lote[i:i+40]:
            if (s["scenario"] - 1) % 10 == 0 and s["scenario"] > i + 1:
                anexo.append(r"\addlinespace[3pt]")
            anexo.append(fila(s["scenario"], s["id"], fecha(s["last_ts"] + 60 * s["period"]),
                              s["mov"], s["tested"], *netos([s])))
        anexo.append("}")
    (HERE/"anexo_deriv.tex").write_text("\n".join(anexo)+"\n", encoding="utf8")


def grafico(lote):
    fig, ax = plt.subplots(figsize=(8.6, 3.65), layout="constrained")
    colores = ["#2269ab", "#8d5284", "#b04127", "#47874f", "#00716c", "#936419"]
    for nombre, color in zip(MODELOS, colores):
        serie = [0]
        for s in lote:
            serie.append(serie[-1] + s["metrics"][nombre]["net"])
        ax.plot(serie, label=nombre, color=color, lw=1.7)
    ax.set(xlim=(0, 200), xticks=range(0, 201, 20), xlabel="Escenario en orden temporal",
           ylabel="Resultado acumulado (USD)", yticks=range(-2000, 1, 500))
    ax.grid(axis="y", color="#d6dfe9")
    ax.spines[["right", "top"]].set_visible(False)
    ax.legend(ncol=3, frameon=False, loc="lower left", fontsize=10, columnspacing=1.1)
    fig.savefig(HERE/"figuras/audcad_modelos.png", dpi=240)
    plt.close(fig)


if __name__ == "__main__":
    filas = leer()
    verificar(filas)
    tablas(filas[:4], filas[4:])
    grafico(filas[4:])
