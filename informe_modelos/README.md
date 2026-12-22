# Informe de modelos

El informe está en `informe.tex`. Los gráficos se generan desde los CSV del estudio en `ml-engine/research/spy_results` con `graficos.py`. Requiere Python con pandas, NumPy y Matplotlib. Desde esta carpeta, regenera los gráficos y compila el PDF con una distribución LaTeX que incluya `babel`, `booktabs`, `tabularx`, `amsmath`, `siunitx` e `hyperref`:

```sh
python graficos.py
pdflatex informe.tex
pdflatex informe.tex
```

El PDF incluye gráficos de observado frente a pronosticado, dispersión, distribución de errores y pronóstico con banda. El segundo cuadro muestra las cinco últimas filas del backtest y compara rendimientos reales y pronosticados. Las métricas guardadas son del estudio econométrico de SPY, no de XGBoost, LightGBM o Random Forest.

## Logos de la carátula

Guarda las imágenes PNG en la subcarpeta `logos` con estos nombres:

- `informe_modelos/logos/logo_unsaac.png`: escudo o logo institucional de la UNSAAC (lado izquierdo).
- `informe_modelos/logos/logo_sistemas.png`: logo de la Escuela Profesional (lado derecho).

Compila desde `informe_modelos` para que LaTeX resuelva esas rutas. Si los archivos aún no están, se mostrarán recuadros de posición como guía; al copiarlos con esos nombres y volver a compilar, aparecerán las imágenes.
