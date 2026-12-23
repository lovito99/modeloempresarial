# Informe de modelos

El informe está en `informe.tex`. Los gráficos se generan desde los CSV del estudio en `ml-engine/research/spy_results` con `graficos.py`. Requiere Python con pandas, NumPy y Matplotlib. Desde esta carpeta, regenera los gráficos y compila el PDF con una distribución LaTeX que incluya `babel`, `booktabs`, `tabularx`, `longtable`, `amsmath`, `siunitx`, `hyperref`, `xurl`, `tikz` y `tocloft`:

```sh
python graficos.py
pdflatex informe.tex
pdflatex informe.tex
```

## Contenido

1. Objetivo y alcance: la plataforma Angelo (simulador) y el estudio SPY (datos reales).
2. Arquitectura: los cuatro servicios de Docker, diagrama y recorrido de una petición.
3. Origen de los datos: generador sintético, Google Noticias, Finnhub, Cámara de EE. UU. y Yahoo Finance, con su caché y lugar de guardado.
4. Base de datos: columnas de `account`, `trades`, `candles`, `alerts` y `audit`, qué pantalla escribe cada campo de `account.settings`, eventos de auditoría y lo que no se guarda.
5. Zonas de la interfaz: encabezado, Terminal, los 11 Skills, Modelos IA, Econometría, Backtesting, Operaciones, Riesgo y `/iqoption`. Para cada una: qué muestra, de dónde trae datos y dónde guarda. Incluye el mapa de rutas de la API.
6. Funcionamiento del bot (ciclo de 3 segundos).
7. Modelos: clasificadores (variables, etiquetas, validación, consenso) y econométricos; archivos del estudio SPY.
8. a 11. Comparación del pronóstico de SPY con el mercado, interpretación, comparación semanal y conclusión.

Si cambian rutas, tablas o pantallas del proyecto, actualiza las secciones 2 a 6.

El PDF incluye gráficos de observado frente a pronosticado, dispersión, distribución de errores y pronóstico con banda. El segundo cuadro muestra las cinco últimas filas del backtest y compara rendimientos reales y pronosticados. Las métricas guardadas son del estudio econométrico de SPY, no de XGBoost, LightGBM o Random Forest.

## Logos de la carátula

Guarda las imágenes PNG en la subcarpeta `logos` con estos nombres:

- `informe_modelos/logos/logo_unsaac.png`: escudo o logo institucional de la UNSAAC (lado izquierdo).
- `informe_modelos/logos/logo_sistemas.png`: logo de la Escuela Profesional (lado derecho).

Compila desde `informe_modelos` para que LaTeX resuelva esas rutas. Si los archivos aún no están, se mostrarán recuadros de posición como guía; al copiarlos con esos nombres y volver a compilar, aparecerán las imágenes.
