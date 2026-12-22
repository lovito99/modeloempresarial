# Modelo cuantitativo SPY: AR / MA / ARIMA + GARCH

## Qué hace
- Descarga automáticamente datos diarios ajustados de SPY desde Yahoo Finance.
- Calcula rendimientos logarítmicos.
- Aplica pruebas ADF de estacionariedad.
- Compara AR, MA y ARMA sobre rendimientos estacionarios, y ARIMA(p,1,q) sobre log-precios por AIC/BIC.
- Estima GARCH, GJR-GARCH y EGARCH con errores t de Student.
- Ejecuta backtesting walk-forward de pronóstico diario.
- Genera un pronóstico de 5 sesiones con bandas aproximadas del 95%.
- Exporta tablas, diagnósticos y gráficos.

## Instalación
Recomendado: Python 3.11 o 3.12 en un entorno virtual.

```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate

pip install -r requirements.txt
```

## Ejecución
```bash
python spy_quant_model.py
```

Opciones:
```bash
python spy_quant_model.py --ticker SPY --period 5y --horizon 5 --backtest-days 126
```

## Archivos generados
Se crea `spy_results/` con:
- `forecast.csv`: pronóstico por sesión.
- `model_comparison.csv`: comparación por AIC/BIC.
- `diagnostics.json`: ADF, diagnósticos y métricas.
- `walk_forward_predictions.csv`: predicciones fuera de muestra.
- `spy_forecast.png`: gráfico histórico y pronóstico.
- `spy_returns.png`: rendimientos diarios.

## Criterios metodológicos
Los modelos AR/MA/ARMA se ajustan sobre rendimientos logarítmicos; el ARIMA se ajusta sobre el logaritmo del precio con una diferencia (d=1). GARCH estima la varianza condicional de los rendimientos y aporta bandas aproximadas; no predice por sí solo la dirección del mercado.

El intervalo del 95% es una aproximación basada en varianzas pronosticadas y supuestos lognormales/gaussianos. El modelo GARCH usa distribución t para la estimación, por lo que se debe interpretar el intervalo como aproximado, no como cobertura garantizada.

El backtest usa ventana expansiva y predicción de un día. La exactitud direccional debe compararse con una referencia simple y no debe confundirse con la probabilidad futura de ganar una operación.

## Limitaciones
- Yahoo Finance/yfinance puede cambiar disponibilidad, formato o límites de acceso; es una fuente de investigación, no un feed institucional garantizado.
- La selección por AIC no garantiza mejor rendimiento futuro.
- El sistema no incorpora noticias, spreads, comisiones, impuestos ni slippage.
- No es asesoramiento financiero ni una garantía de rentabilidad.
