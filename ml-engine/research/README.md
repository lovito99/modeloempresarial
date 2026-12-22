# Estudio cuantitativo SPY: AR / MA / ARIMA + GARCH

Versión de investigación del modelo docente. Los cálculos viven en `ml-engine/econometrics` y son los mismos que usa la pestaña **Econometría** del simulador con precios sintéticos. Este script añade la descarga de Yahoo Finance, las tablas y los gráficos.

## Qué hace
- Descarga cierres diarios ajustados (por defecto SPY, 5 años) y calcula rendimientos logarítmicos.
- Aplica la prueba ADF al log-precio y a los rendimientos.
- Compara por AIC modelos AR, MA y ARMA sobre rendimientos (con constante) y ARIMA(p,1,q) sobre el log-precio.
- Estima GARCH, GJR-GARCH y EGARCH con errores t de Student sobre los residuos del modelo de media elegido (ARIMA-GARCH en dos etapas).
- Ejecuta un backtest walk-forward a un día con ventana expansiva.
- Pronostica el horizonte pedido con banda aproximada del 95%.

## Ejecución
Desde `ml-engine`, con Python 3.11 o 3.12:

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r research/requirements.txt
python research/spy_quant_model.py --ticker SPY --period 5y --horizon 5 --backtest-days 126
```

Opciones adicionales: `--refit N` reestima los parámetros del backtest cada N sesiones (1 por defecto, como el original) y `--max-order` limita p y q (3 por defecto). También puedes usar `SPY_Modelo_Cuantitativo.ipynb` desde esta carpeta.

## Archivos generados en `spy_results/`
- `forecast.csv`: rendimiento, volatilidad, precio central, banda y probabilidad implícita por sesión.
- `model_comparison.csv`: AIC y BIC de todos los modelos de media.
- `diagnostics.json`: ADF, modelos elegidos, diagnósticos, métricas del backtest y señal.
- `walk_forward_predictions.csv`: rendimientos reales y pronosticados fuera de muestra.
- `spy_forecast.png` y `spy_returns.png`.

## Cambios respecto al script original
- El precio central sale del mejor modelo por AIC entre todas las familias. Antes el precio venía del ARIMA y el rendimiento de otro modelo, y podían contradecirse.
- La señal es NEUTRAL cuando la probabilidad implícita de subida queda entre 48% y 52%. Antes un cambio de 4·10⁻¹⁶ se marcaba como ALCISTA.
- La referencia del backtest es la dirección más frecuente del tramo, no solo la tasa de días al alza.
- Las series se escalan a varianza unitaria antes de estimar. Con rendimientos intradía de divisas el optimizador no convergía. El AIC y el BIC se informan en las unidades originales.
- El GARCH se ajusta sobre los residuos del modelo de media, así la prueba de Ljung-Box de los residuos estandarizados evalúa el modelo completo.
- La simulación del EGARCH usa una semilla fija para que el resultado sea reproducible.

## Limitaciones
- Yahoo Finance es una fuente de investigación y puede cambiar su disponibilidad o formato.
- Las fechas del pronóstico son días hábiles y no excluyen festivos de mercado.
- El intervalo del 95% supone errores gaussianos sobre el rendimiento acumulado. Es aproximado.
- La selección por AIC no garantiza mejor rendimiento futuro. No incluye noticias, spreads, comisiones, impuestos ni deslizamiento.
- No es asesoramiento financiero ni garantiza rentabilidad.
