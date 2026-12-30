# Informe de modelos

El PDF se compila desde esta carpeta. Las tablas y las figuras del corte están incluidas en el repositorio. Para compilar basta con LaTeX y los paquetes declarados en el preámbulo de informe.tex.

~~~sh
pdflatex -halt-on-error informe.tex
pdflatex -halt-on-error informe.tex
~~~

## Corte de PostgreSQL del 30 de diciembre de 2026

El informe presenta las pruebas 1 a 4 por separado y los 200 escenarios de AUD/CAD de los registros 5 a 204. La sección de la API explica la entrada, las columnas guardadas, los campos JSONB y la consulta de detalle. La sección Skills describe las once herramientas y sus fuentes. Los netos son hipotéticos.

Para regenerar los resultados con el servicio database de quantia-dev en ejecución, se requiere Docker Compose y Python con Matplotlib y zonas horarias. Desde esta carpeta, antes de las dos compilaciones, ejecutar

~~~sh
../documentacion/.venv/bin/python exportar_simulaciones.py
~~~

El programa lee deriv_simulations en una transacción de solo lectura, sin extraer las cuentas. Contrasta los instantes y rendimientos con ../documentacion/resultados/audcad_200/cierres.csv y recalcula operaciones, aciertos, netos, MAE y MSE de cada modelo a partir de las predicciones almacenadas. Produce tablas_deriv.tex, anexo_deriv.tex y figuras/audcad_modelos.png. Las fechas de fin se calculan como apertura de la última vela más su duración, en hora de Lima. No envía órdenes ni repite las simulaciones. Si se cambia el corte, también hay que revisar las cifras del texto y los ejemplos del informe.

## Otros estudios

El CSV simulaciones_direccionales_deriv.csv, resultados_deriv.json y la figura deriv_direcciones.png son el corte archivado de EUR/USD del 30 de diciembre entre las 11:04 y las 14:47 UTC. El script histórico generar_resultados_deriv.py usa otra configuración de Compose. El ID 2 de quantia-dev termina el 29 de diciembre y corresponde a otra muestra. Se conserva el archivo original fuera del recuento de 204 pruebas.

Las figuras de SPY se regeneran con graficos.py a partir de ../ml-engine/research/spy_results usando pandas, NumPy y Matplotlib. Las métricas de SPY son del modelo econométrico.

## Logos de la carátula

Guarda las imágenes PNG en la subcarpeta `logos` con estos nombres:

- `informe_modelos/logos/logo_unsaac.png`: escudo o logo institucional de la UNSAAC (lado izquierdo).
- `informe_modelos/logos/logo_sistemas.png`: logo de la Escuela Profesional (lado derecho).

Compila desde `informe_modelos` para que LaTeX resuelva esas rutas. Si los archivos aún no están, se mostrarán recuadros de posición como guía; al copiarlos con esos nombres y volver a compilar, aparecerán las imágenes.
