# Taller 8 de Análisis de datos empresariales

El [informe en PDF](taller8.pdf) compara seis métodos de pronóstico en Angelo. La fuente principal es [taller8.tex](taller8.tex). Se incluyen una [copia en Word](taller8.docx) y un [cuaderno de Jupyter](taller8.ipynb) con ejemplos ejecutados y dos simuladores de escenarios.

## Compilar el informe

Desde esta carpeta, con MiKTeX o TeX Live y el soporte de español de Babel, ejecuta

```sh
pdflatex -interaction=nonstopmode -halt-on-error taller8.tex
pdflatex -interaction=nonstopmode -halt-on-error taller8.tex
```

Para usar Overleaf, sube `taller8.tex` junto con las carpetas `figuras/` y `logos/` y selecciona pdfLaTeX. Los datos de portada provienen de `../informe_modelos/informe.tex`. El PDF se puede compilar sin Python. El archivo Word es una copia editable independiente.

## Repetir el experimento

Desde esta carpeta, con Python 3.12 y el directorio vecino `../ml-engine/` del proyecto, ejecuta

```sh
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python taller8.py
jupyter lab taller8.ipynb
```

Ejecuta las celdas en orden para activar los controles interactivos. El cuaderno coteja el primer pronóstico de cada método con el script y comprueba que cambiar los precios futuros no altere predicciones anteriores.

- El generador de Angelo produce 1800 cierres sintéticos de cinco minutos por par con el reloj fijado al inicio de la cuenta. Las últimas 360 velas de EUR/USD se reservan para comparar los seis modelos y el retorno cero.
- El estudio diario de SPY se lee de `../ml-engine/research/spy_results/walk_forward_predictions.csv` y se evalúa por separado. El ejemplo no consulta datos externos ni envía órdenes.
- El script regenera los CSV de `resultados/` y los gráficos de `figuras/`. Si se modifican los datos o las ventanas, actualiza también los valores e interpretaciones escritos en el informe y el cuaderno antes de volver a compilar.
