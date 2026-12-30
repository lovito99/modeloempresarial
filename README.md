# Angelo · AI Trading Platform

Angelo abre **Deriv DEMO** como cuenta principal. Las herramientas consultan precios de la API guardados en PostgreSQL y los contratos usan saldo virtual. El menú de cuenta permite abrir el [simulador local](http://localhost:5173/#local) con precios generados e historial de ejemplo. La ejecución con dinero real está deshabilitada.

## Inicio rápido

### Archivos de configuración

| Archivo | Lo lee | Contenido |
| --- | --- | --- |
| `.env` (raíz) | Docker Compose | `PORT`, `POSTGRES_PASSWORD`, `FINNHUB_API_KEY` (motor de IA) |
| `backend/.env` | Backend (Docker vía `env_file`, `npm start` y `npm run dev`) | `TZ`, `DERIV_APP_ID`, `DERIV_REDIRECT_URI`, `DERIV_TOKEN`, límites y recolección de datos |
| `frontend/.env` | Vite (`npm run dev`) | `BACKEND_URL` y `DEV_PORT`. Sin secretos: no se incluye en la imagen y no llega al navegador |

Cada uno tiene su `.env.example`. Copia el ejemplo, quita `.example` y completa los valores. Git ignora los tres `.env`.

### Zona horaria

Configura `TZ=America/Lima` en `backend/.env`. El backend envía la zona horaria a las dos cuentas de la terminal. Los relojes, alertas, historiales, archivos CSV y Time Machine usan esa zona, incluso si el navegador está en otro país. Los límites diarios, semanales y mensuales comienzan a las 00:00 locales del día, del lunes y del primer día del mes, respectivamente. Las velas y los vencimientos conservan sus instantes originales en UTC.

Para cambiar de zona usa un identificador IANA y reinicia el backend. En desarrollo vuelve a ejecutar `npm run dev` desde `backend`. Con Docker Compose ejecuta `docker compose up -d --force-recreate --no-deps backend` desde la raíz. La zona se actualiza al recibir el estado de la cuenta.


Con Docker y Docker Compose, desde esta carpeta, ejecuta

```sh
docker compose up -d --build
docker compose ps
```

Abre [la terminal](http://127.0.0.1:8088). Para cambiar el puerto, define `PORT` antes del arranque. Para detener los servicios conservando el volumen de datos, usa `docker compose down`. Los registros se consultan con `docker compose logs -f backend ml`.

El frontend se compila con [Node de Chainguard](https://images.chainguard.dev/directory/image/node/overview) y se sirve con [Nginx de Chainguard](https://images.chainguard.dev/directory/image/nginx/overview) en el puerto interno 8080. Las dos imágenes se fijan por SHA-256 en `frontend/Dockerfile`. Para incorporar una actualización hay que cambiar el identificador correspondiente y reconstruir el frontend con `docker compose up -d --build --no-deps frontend`.

El panel se publica solo en la interfaz local. No incluye autenticación ni separación de usuarios. Todas las pestañas comparten la cuenta. Si se cambia `POSTGRES_PASSWORD`, debe configurarse antes de inicializar la base. El valor predeterminado es exclusivo del entorno local.

## Cuenta de práctica de IQ Option

En el menú **Simulador local**, elige **DEMO de IQ Option**. La [pantalla de acceso](http://localhost:5173/iqoption) también está disponible en [Docker](http://127.0.0.1:8088/iqoption). **Iniciar sesión en IQ Option** lleva al [inicio de sesión oficial](https://iqoption.com/es/login) en otra pestaña. Selecciona el [saldo de práctica](https://iqoption.com/es/demo-trading) y cierra tu sesión desde el bróker.

También puedes abrir el mismo inicio de sesión desde **Simulador local → Cuenta REAL** o desde el icono de perfil. Este enlace no vincula cuentas. La vista de IQ Option no carga la cartera local, las velas sintéticas ni los controles del bot. Angelo no solicita credenciales, no consulta el saldo del bróker y no envía órdenes. El bot del simulador permanece independiente y requiere una selección explícita de `account: "local"` al iniciarlo con `POST /api/bot`.

## Cuenta DEMO de Deriv (API)

La pestaña **Deriv DEMO** conecta el backend con la [API de opciones de Deriv](https://developers.deriv.com) para operar con dinero **virtual**. El backend rechaza cuentas reales y nunca abre el WebSocket real.

1. En el [portal de desarrolladores](https://developers.deriv.com/docs/intro/oauth/) registra una aplicación **OAuth 2.0** con el alcance `trade` y copia su **App ID**.
2. Registra como URL de retorno `http://localhost:8088/api/deriv/callback` (Docker) o `http://localhost:5173/api/deriv/callback` (desarrollo). Debe coincidir exactamente: puerto, `http` y sin barra final.
3. Copia `backend/.env.example` como `backend/.env` y completa `DERIV_APP_ID` y `DERIV_REDIRECT_URI` con esa misma URL. Opcionalmente fija `DERIV_ACCOUNT_ID` y `DERIV_MAX_STAKE` (10 por defecto).
4. Aplica la configuración con `docker compose up -d --build backend`, o reinicia `npm run dev` en `backend`, que lee `backend/.env`.
5. Abre **Deriv DEMO** y pulsa **Iniciar sesión con Deriv** (o **Crear cuenta en Deriv** si no tienes una: recibirás una cuenta DEMO con USD 10,000 virtuales). Deriv te devuelve a Angelo con la sesión iniciada.

Inicio de sesión: `GET /api/deriv/login` genera `state` y un par PKCE (S256) y redirige a `https://auth.deriv.com/oauth2/auth`. Deriv vuelve a `/api/deriv/callback`, donde el backend comprueba `state` (un solo uso, 10 minutos) y canjea el código en `https://auth.deriv.com/oauth2/token`. El token se guarda en la tabla `broker_auth` con su vencimiento (hoy unos 30 días). Deriv no entrega token de renovación: al vencer, o si la API responde 401, la sesión se borra y hay que volver a iniciarla. **Cerrar sesión** borra el token. Como alternativa sin OAuth se puede definir `DERIV_TOKEN` con un token personal (PAT); en ese caso se envía también la cabecera `Deriv-App-ID`.

Flujo de conexión (`broker-adapters/deriv`): `GET /trading/v1/options/accounts` elige la cuenta DEMO, `POST .../accounts/{id}/otp` entrega una URL de un solo uso válida 120 s, y el WebSocket abierto con ella consulta `balance`, `active_symbols`, `ticks_history` (velas), `proposal` + `buy` (contratos Sube/Baja, `CALL`/`PUT`) y `proposal_open_contract`. Cada petición REST lleva `Authorization: Bearer <token>`.

| Ruta | Uso |
| --- | --- |
| `GET /api/deriv/login` | Inicia OAuth (`?signup=1` muestra el registro) |
| `GET /api/deriv/callback` | Retorno de Deriv: canjea el código |
| `POST /api/deriv/logout` | Borra la sesión |
| `GET /api/deriv/status` | Sesión, cuenta DEMO, conexión y saldo |
| `GET /api/deriv/symbols` | Activos disponibles en el catálogo de la cuenta |
| `GET /api/deriv/durations?symbol=frxEURUSD` | Minutos disponibles para Sube (`BUY`) y Baja (`SELL`) según el activo |
| `GET /api/deriv/chart?symbol=frxEURUSD&period=5` | Hasta 5.000 velas cerradas de PostgreSQL y la vela en formación por separado. Con `update=1` devuelve los últimos cinco cierres |
| `GET /api/deriv/candles?symbol&period` | Guarda velas cerradas en PostgreSQL y devuelve las últimas 240 |
| `POST /api/deriv/order` | Compra con confirmación: `{symbol, side, stake, minutes, confirm: true}` |
| `GET /api/deriv/trades` | Hasta 100 contratos de la cuenta DEMO activa, con los abiertos primero y la oferta de cierre disponible |
| `POST /api/deriv/sell` | Venta anticipada con `{contractId, minimum, confirm: true}`. El mínimo es el importe total que se acepta recibir |
| `POST /api/deriv/simulations` | Ejecuta y guarda la comparación histórica de seis modelos |
| `GET /api/deriv/simulations?symbol=frxEURUSD&period=1` | Últimas 30 simulaciones de la cuenta para esa serie |
| `GET /api/deriv/simulations/:id` | Métricas y pronósticos por vela de una simulación de la cuenta |

El selector de duración consulta [los contratos disponibles en Deriv](https://developers.deriv.com/comparison/contracts-for/) y muestra los minutos enteros admitidos entre 1 y 60. El intervalo del gráfico es independiente. Antes de solicitar precio, el backend vuelve a validar la duración para la dirección elegida. Una duración incompatible devuelve HTTP 422 y se cancela el envío. Si se interrumpe la conexión con Angelo, la interfaz descarta la confirmación pendiente y reconecta sin repetir compras.

Los contratos se guardan en la tabla `broker_trades`, separada del saldo del simulador. El ciclo del backend consulta cada 10 s los contratos vencidos y registra su resultado. Cada orden respeta la parada de emergencia, el límite de operaciones simultáneas de **Riesgo** y `DERIV_MAX_STAKE`. El token nunca se envía al navegador: el de OAuth se guarda en `broker_auth` de la base local y el PAT solo vive en el entorno del backend. Las divisas cierran el fin de semana; los índices sintéticos operan 24/7. El bot del simulador no opera en Deriv.

### Aprendizaje con precios de la API

El backend crea las tablas al iniciar y conserva los datos existentes. Abre [Deriv DEMO](http://localhost:5173/#deriv) y selecciona el activo y el período en el gráfico. El último cambio válido fija la serie compartida que sigue aprendiendo con la página cerrada. El ajuste inicial toma los parámetros de la instalación. Después, **Modelos IA**, **Riesgo** y **Budget Manager** guardan sus cambios en un perfil propio de Deriv. La parada de emergencia es común.

- El recolector consulta [ticks_history de Deriv](https://developers.deriv.com/comparison/ticks-history/). La clasificación necesita entre 400 y 1.800 velas cerradas de la fuente `deriv`. Con `DERIV_FEED=0` se detienen la recolección y el aprendizaje en segundo plano. El gráfico autenticado puede seguir guardando cierres mientras esté abierto.
- Una vez por minuto se revisa la serie activa. Se reutiliza el cálculo mientras coincidan la ventana y los parámetros. Con un cierre nuevo se vuelven a ajustar XGBoost, LightGBM y Random Forest según los modelos habilitados. Se excluyen las etiquetas que cruzan huecos temporales. El ajuste final incorpora los movimientos ya observados. Los resultados de contratos y las noticias quedan fuera del entrenamiento.
- La [validación cronológica](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.TimeSeriesSplit.html) reserva el último 20 % de ejemplos, hasta 300, y compara la clasificación de máxima probabilidad con la frecuencia de la clase mayoritaria. El ajuste final emplea todas las etiquetas disponibles y aplica el umbral configurado para emitir una señal.
- **Historial de señales** conserva la primera señal emitida antes del siguiente cierre. Cuando llega la vela siguiente exacta se determina subida, bajada o neutralidad con una banda del 8 % del rango previo. Las señales sin cierre quedan pendientes y se excluyen del recuento. Se muestran aparte los aciertos de compra o venta. Los recuentos acumulan configuraciones distintas de la misma serie. La predicción cubre una vela y el contrato puede durar más. Ningún aprendizaje ejecuta compras.
- **Backtesting** usa tres tramos cronológicos con retorno hipotético. **Time Machine** ajusta los modelos con las velas cerradas hasta la hora elegida y comprueba después el resultado. Ambas pruebas se guardan sin modificar el saldo.

| Ruta de Deriv | Uso |
| --- | --- |
| `GET /api/deriv/state` | Perfil de modelos, límites, operaciones, alertas y cartera virtual |
| `POST /api/deriv/learn` | Seleccionar la serie para el aprendizaje en segundo plano con `symbol` y `period` |
| `GET /api/deriv/analysis?symbol=frxEURUSD&period=1` | Clasificación, validación, últimas 20 señales y aciertos en vivo |
| `POST /api/deriv/train` | Aplicar los parámetros de los clasificadores a Deriv |
| `GET /api/deriv/scan` | Indicadores de hasta 60 series con 400 velas disponibles |
| `GET /api/deriv/econometrics` | Estudio econométrico con activo, intervalo y horizonte |
| `POST /api/deriv/backtest`, `POST /api/deriv/replay` | Simulaciones históricas con los precios de PostgreSQL |
| `GET /api/deriv/risk/report` | Riesgo de los contratos de la cuenta DEMO registrados en Angelo |
| `POST /api/deriv/risk`, `POST /api/deriv/budget` | Límites aplicados antes de una compra DEMO |
| `POST /api/deriv/alerts`, `POST /api/deriv/alerts/delete` | Alertas de precio de un minuto |

### Cerrar antes del vencimiento

En **Contratos DEMO**, pulsa **Cerrar por** para revisar cuánto recibirías y la ganancia o pérdida estimada. Si pagaste $1 y la oferta es de $0.70, cerrar supone una pérdida estimada de $0.30. **Cancelar** conserva la posición. **Confirmar cierre** solicita la [venta anticipada a Deriv](https://developers.deriv.com/comparison/sell/) con la oferta mostrada como mínimo. Si la oferta baja, revisa el nuevo precio antes de confirmar otra vez. El resultado final se calcula con el importe que Deriv confirma.

La tabla consulta los contratos cada tres segundos mientras hay posiciones abiertas. Si [Deriv no ofrece la venta](https://developers.deriv.com/es/comparison/proposal-open-contract/) o no hay una oferta positiva, el cierre queda deshabilitado. El vencimiento original se conserva y el saldo de resultados usa el momento del cierre efectivo.

### Simular y guardar en Deriv DEMO

En [Deriv DEMO](http://localhost:5173/#deriv), elige el activo y el intervalo del gráfico. Los botones superiores cambian la duración de la vela entre 1, 2, 3, 5, 10, 15 y 30 minutos, 1, 2, 4 y 8 horas o 1 día. **Vista** cambia el rango visible sin alterar el intervalo ni la duración de una orden. **Todo** ajusta la vista al historial cargado. Puedes desplazar el gráfico, ampliar con la rueda o los botones, inspeccionar valores OHLC, alternar entre velas y línea y ocultar las medias EMA 9 y EMA 21.

La hora de apertura se muestra en la zona del backend. Las velas mantienen la alineación temporal de Deriv. El gráfico visible consulta la API cada tres segundos y aparta la vela en formación de los cierres que guarda. Si hay menos de 400 velas cerradas, puedes explorar el gráfico sin señal de IA. Con la pantalla abierta, Angelo consulta el saldo cada 10 segundos y acelera la consulta de contratos cuando hay posiciones abiertas. Guarda un registro de saldo por minuto y cuenta, y actualiza las velas cerradas sin duplicarlas. Para mantener la recolección de un activo con la pantalla cerrada, actívalo en **Datos reales**.

En **Simulación histórica**, indica el importe y el porcentaje de ganancia por acierto. Pulsa **Simular y guardar**. Puedes recuperar una prueba en **Historial guardado** y descargar los rendimientos observados y pronosticados en puntos básicos con **Pronósticos CSV**. Esta acción no invoca la compra de contratos. El formulario **Orden DEMO** sigue siendo independiente y requiere confirmación.

En **Contratos DEMO → Pruebas históricas** puedes consultar todas las simulaciones de la cuenta activa y filtrar por activo o movimiento. Cada columna de modelo representa una estrategia independiente. Al pulsar un escenario se muestran los resultados y la descarga de pronósticos. El movimiento se calcula sobre las velas evaluadas. Se considera lateral un cambio compuesto entre −0,10 % y +0,10 %. Las pruebas anteriores sin ese dato muestran un guion.

Para reproducir los 200 escenarios de AUD/CAD con el backend local y una sesión DEMO activa, ejecuta `documentacion/.venv/bin/python documentacion/simular_audcad.py --api` desde la raíz con las dependencias del Taller 8. El script envía cada ventana de `documentacion/resultados/audcad_200/cierres.csv` al simulador y compara las métricas devueltas con el cálculo local. Repetir el mismo escenario conserva su identificador. Sin `--api` el cálculo solo genera los CSV locales.

También puedes iniciar una simulación desde la API local con una sesión DEMO activa. Aquí el porcentaje se expresa como fracción.

```sh
curl -fsS http://localhost:3000/api/deriv/simulations \
  -H 'Content-Type: application/json' \
  -d '{"symbol":"frxEURUSD","period":5,"stake":1,"payout":0.8}'
```

El backend solicita historial a Deriv y lee de PostgreSQL entre 400 y 1800 cierres comunes por activo. El panel reúne el activo elegido con hasta tres divisas del grupo EUR/USD, GBP/USD, USD/JPY y AUD/USD, o con los índices Volatility 100 y 50 para instrumentos sintéticos. Se eliminan los símbolos repetidos.

El motor usa el 80 % inicial para el ajuste y evalúa el resto a una vela. Las pausas entre sesiones permanecen en la serie de ajuste. Se omiten las ventanas de prueba que contienen saltos de tiempo en las doce transiciones más recientes. Cada modelo predice Sube o Baja según el signo del rendimiento. Si predice cero, no opera. Si el precio empata, se pierde el importe. El resultado usa un pago hipotético fijo, sin comisiones. La fila de retorno cero sirve como referencia. El código compartido con el informe está en `ml-engine/econometrics/workshop.py`.

## Datos reales y modelado

La pestaña **Datos reales** guarda precios reales de Deriv y entrena los modelos con ellos. La recolección usa el WebSocket **público** de Deriv (`wss://api.derivws.com/trading/v1/options/ws/public`), así que no necesita cuenta ni inicio de sesión.

- **Recolección** (`backend/src/marketdata.ts`): al arrancar y luego cada minuto, el backend pide `ticks_history` (`style: candles`) para cada activo seguido en los 5 intervalos base de 1, 5, 15, 30 y 60 minutos. Los demás intervalos se solicitan al seleccionarlos y se mantienen durante el aprendizaje de la serie activa. Primero completa las velas nuevas y después retrocede página a página hasta `DERIV_FEED_DEPTH` velas (5,000 por defecto). Solo se guardan velas **cerradas** y alineadas al intervalo. Cada pasada hace como máximo 30 peticiones.
- **Activos**: por defecto EUR/USD, GBP/USD, USD/JPY, AUD/USD, BTC/USD y el índice sintético Volatility 100. Desde la pestaña se puede agregar o quitar cualquier activo del catálogo de Deriv (divisas, cripto, índices sintéticos, índices y materias primas). Deriv no ofrece USDT.
- **Modelado**: **Entrenar con datos reales** envía hasta 5,000 velas al motor de IA. *Clasificación* usa XGBoost, LightGBM y Random Forest con los parámetros de **Modelos IA** y valida con el 20% final frente a la clase más frecuente (`POST /analyze_series`). *Econometría* aplica ARIMA-GARCH con backtest walk-forward (`POST /econometrics_series`). Cada entrenamiento se guarda en `model_runs`.

### Estructura de la base de datos

| Tabla | Contenido |
| --- | --- |
| `market_candles` | Todas las velas: `source` (`synthetic` o `deriv`), `symbol`, `period` (min), `ts`, OHLC y `volume` (vacío en Deriv). Clave primaria `(source, symbol, period, ts)` |
| `candles` | Vista de compatibilidad: las velas `synthetic` de `market_candles` |
| `instruments` | Catálogo de Deriv: nombre, mercado, submercado, `pip_size` y `tracked` (si se recolecta) |
| `market_series` | Estado de cada serie: historial completo, última sincronización y último error |
| `model_runs` | Entrenamientos: tipo, activo, intervalo, velas usadas y su rango, parámetros, métricas y resultado completo |
| `deriv_learning` | Serie activa y parámetros de modelos, riesgo y presupuesto |
| `deriv_predictions` | Señal inicial, entrenamiento, hora de emisión y clase observada por vela |
| `deriv_research` | Parámetros y resultados de Backtesting y Time Machine |
| `deriv_alerts` | Condiciones y primer cierre de Deriv que alcanza el precio |
| `account`, `trades`, `alerts`, `audit` | Simulador local, parada común y registro de eventos |
| `broker_trades`, `broker_auth` | Contratos y sesión de Deriv DEMO |
| `deriv_balances` | Saldo virtual y moneda por cuenta DEMO y minuto observado |
| `deriv_simulations` | Cuenta, activo, intervalo, panel, parámetros, rango, métricas y pronósticos de cada prueba |

Al arrancar, el backend migra automáticamente una base existente: copia la antigua tabla `candles` a `market_candles` con `source='synthetic'` y la reemplaza por la vista.

| Ruta | Uso |
| --- | --- |
| `GET /api/data/summary` | Series guardadas, rango de fechas y estado |
| `GET /api/data/instruments` | Catálogo de activos |
| `POST /api/data/track` | `{symbol, tracked}` activa o desactiva la recolección |
| `POST /api/data/sync` | Fuerza una pasada de recolección |
| `GET /api/data/candles?symbol&period&limit` | Velas guardadas |
| `POST /api/data/train` | `{symbol, period, kind, horizon}` entrena y guarda en `model_runs` |
| `GET /api/data/runs` | Últimos 50 entrenamientos |

## Simulación opcional con el generador local

Selecciona **Simulador local** en el menú de cuenta para usar este modo.

1. En **Terminal**, selecciona un par y un intervalo. El gráfico muestra hasta 240 velas cerradas en la zona horaria configurada. El porcentaje junto al precio compara los últimos 72 intervalos. Puedes ocultar las medias y el volumen con el botón de indicadores.
2. En **Modelos IA**, elige clasificadores, cantidad de árboles, profundidad base y confianza mínima. **Entrenar y aplicar** actualiza la configuración compartida. La precisión compara tres clases en las 150 muestras finales de validación. Es distinta de la tasa de operaciones ganadas.
3. En **Backtesting**, elige de 150 a 600 velas de prueba, el retorno, la comisión fija y el importe. El motor reentrena en tres ventanas de historial creciente y evalúa cada bloque posterior. La curva representa el resultado acumulado en dólares. Estas pruebas no modifican el saldo ni aplican los límites de la cuenta.
4. En **Riesgo**, configura el importe fijo, las pérdidas diarias, el máximo de operaciones abiertas y la exposición. La calculadora es independiente de la configuración del bot.
5. En **Terminal**, pulsa **Iniciar bot** y confirma la simulación. La primera decisión llega al siguiente cierre. Al elegir 1m se evalúa cada minuto. Cambiar de gráfico no mueve el bot. El proceso continúa aunque se cierre la pestaña. **Detener bot** cancela nuevas entradas. **Parada de emergencia** también exige desbloqueo manual. Las operaciones pendientes se liquidan al vencimiento o al recuperar el servicio.
6. En **Econometría**, elige activo, intervalo y horizonte (1 a 20 velas). El motor compara por AIC modelos AR, MA y ARMA sobre los rendimientos logarítmicos y ARIMA(p,1,q) sobre el log-precio, y estima la volatilidad con GARCH, GJR-GARCH y EGARCH (t de Student) sobre los residuos del modelo elegido. Muestra el pronóstico con banda aproximada del 95%, las pruebas ADF, los diagnósticos de residuos y un backtest walk-forward a una vela frente a la dirección más frecuente. El primer cálculo tarda unos segundos y se reutiliza hasta el siguiente cierre. Este estudio no alimenta al bot.
7. En **Operaciones**, filtra por origen para aislar las decisiones del bot y descarga el CSV. La campana muestra los últimos 100 eventos de auditoría.

## Skills

La pestaña **Skills** reúne 11 herramientas. Las marcadas como *real* consultan fuentes públicas externas. Las demás siguen el origen elegido en el menú de cuenta. En Deriv, el escáner y las pruebas usan la base de datos de la API y el ejecutor abre el formulario de confirmación DEMO.

| # | Skill | Qué hace |
| --- | --- | --- |
| 01 | Chart Scanner | Analiza los activos e intervalos disponibles con medias, MACD, RSI, ADX, ATR y Bollinger, y los ordena por puntuación técnica. Al pulsar una fila se abre en la terminal. |
| 02 | News Monitor *(real)* | Muestra titulares de los últimos 7 días del RSS de Google Noticias con un tono alcista o bajista estimado por palabras clave. |
| 03 | Entry Timer | Cuenta atrás hasta el cierre de la vela y lista de comprobación: señal, precisión, escáner, RSI, límites y ventana de 15 s. |
| 04 | Exit Planner | Seguimiento de las operaciones abiertas hasta su vencimiento y niveles de stop y objetivo calculados por ATR. |
| 05 | Time Machine | Reentrena los modelos con los datos disponibles en un momento pasado y compara su señal con lo que ocurrió después. |
| 06 | Risk Manager | Tasa de acierto, esperanza, factor de beneficio, caída máxima, rachas y uso de los límites. Kelly y el punto de equilibrio con pago fijo solo se muestran en el simulador local. |
| 07 | Budget Manager | Objetivo diario, pérdida semanal máxima y presupuesto mensual según la zona horaria del backend. Al alcanzarse se bloquean nuevas entradas del bot y manuales. Con 0 la regla queda desactivada. |
| 08 | Order Executor | Órdenes manuales con confirmación y límites de la cuenta elegida. Sin dinero real. |
| 09 | Price Alerts | Alertas de precio sobre el cierre de 1 minuto, con un máximo de 20 activas. Se registran en la campana y, si das permiso, como notificación del navegador. |
| 10 | Earnings Analyst *(real)* | BPA real frente al estimado, tasa de sorpresas y calendario de los próximos 7 días. Usa la API de Finnhub y requiere `FINNHUB_API_KEY`. |
| 11 | Pelosi Tracker *(real)* | Operaciones declaradas en los Periodic Transaction Reports oficiales de la Cámara de EE. UU. Busca por apellido. Las operaciones se declaran hasta 45 días después de realizarse. |

Para Earnings Analyst, crea una clave gratuita en [Finnhub](https://finnhub.io), copia `.env.example` como `.env`, completa `FINNHUB_API_KEY` y ejecuta `docker compose up -d ml`. Si una fuente externa falla, el skill muestra el error y nunca inventa datos. El resto de la terminal sigue funcionando sin conexión.

## Datos y comportamiento del simulador local

- La cuenta parte de USD 10,000 y trae 128 operaciones de ejemplo. Estas cuentan en las estadísticas y en el resultado diario. El historial de ejemplo no procede de los modelos. Los gráficos pequeños resumen saldo acumulado, beneficio móvil de 12 operaciones, actividad por bloques de 8 horas y acierto acumulado.
- El generador de minutos usa semillas fijas por activo y el reloj se ancla al inicio de la hora en que se creó la cuenta. Las series de 5, 15, 30 y 60 minutos se agregan desde el mismo historial. Esta versión limita el reloj simulado a 366 días por cuenta.
- Los indicadores se calculan sobre 1,800 velas. La clase de entrenamiento depende del movimiento de la vela siguiente y de una banda del 8% del rango de la vela actual. La última vela no tiene etiqueta. Para la inferencia final se entrena con las 1,799 muestras etiquetadas. Los modelos viven en memoria durante el cálculo y la API guarda en caché los resultados por configuración y cierre.
- La señal promedia las probabilidades de las tres clases con el mismo peso por modelo. El bot espera si la probabilidad máxima queda por debajo del umbral. Los porcentajes de confianza no están calibrados contra mercados reales.
- Cada operación dura una vela. Un acierto suma el 80% del importe, un fallo o empate pierde el importe. El simulador no aplica comisiones ni deslizamiento. El límite diario empieza a las 00:00 de la zona configurada y reserva el importe en riesgo. No hay Martingala.
- Se rechazan señales con más de 15 segundos de retraso. La ejecución se bloquea ante errores del motor, una vela con cambio superior al 5% o precisión de validación inferior al 30%. Estos límites son ilustrativos. Un reinicio del backend detiene el bot. El estado de conexión del encabezado corresponde a la terminal local.
- La simulación no estima la rentabilidad futura. Las tendencias del generador, los resultados precargados y los precios de ejecución simplificados limitan la interpretación de los resultados.

## Servicios y comprobaciones

| Servicio | Función |
| --- | --- |
| frontend | Vue 3, TypeScript, [Lightweight Charts de TradingView](https://www.tradingview.com/), Nginx |
| backend | Node.js, TypeScript, Express y WebSocket. Coordina riesgo, bot y auditoría |
| ml | FastAPI, XGBoost, LightGBM, Random Forest y validación cronológica en Python. El paquete `econometrics` añade ARIMA-GARCH con statsmodels y arch |
| database | PostgreSQL 17 con volumen persistente para cuenta, velas consultadas, operaciones y eventos |

La inicialización SQL admite TimescaleDB si se elige una imagen compatible en una **instalación nueva**, por ejemplo con `DB_IMAGE=timescale/timescaledb:latest-pg17`. El script se ejecuta una sola vez al crear el volumen. La configuración probada usa PostgreSQL 17.

```sh
docker compose exec -T ml python -m unittest -v
docker compose exec -T backend node --test dist/backend/src/risk.test.js
curl -fsS http://127.0.0.1:8088/api/health
curl -fsS 'http://127.0.0.1:8088/api/market?symbol=EUR%2FUSD&period=5'
```

## Estudio con datos reales (modelo docente)

`ml-engine/research` conserva el estudio diario de SPY con datos de Yahoo Finance. Usa el mismo paquete `econometrics` que la pestaña **Econometría** y exporta tablas y gráficos a `ml-engine/research/spy_results`. No forma parte de la imagen Docker y necesita internet.

```sh
cd ml-engine
python -m venv .venv && . .venv/bin/activate
pip install -r research/requirements.txt
python research/spy_quant_model.py --ticker SPY --period 5y --horizon 5 --backtest-days 126
```

## Backend y frontend en dos terminales

Con Node.js 22 o superior y Docker Compose, abre dos terminales en la raíz de `modeloempresarial`. Ejecuta `npm ci` en cada carpeta solo la primera vez o cuando cambien las dependencias.

**Terminal 1 · Backend**

```sh
cd backend
npm ci
npm run dev
```

Elige un solo comando para el backend. `npm run dev` recarga el servidor al editar los archivos. `npm start` compila TypeScript y ejecuta la versión compilada. Ambos usan el puerto 3000.

Por defecto, ambos comandos levantan PostgreSQL en `127.0.0.1:18082` y FastAPI en `127.0.0.1:18081` con Docker Compose y esperan a que estén disponibles. El puerto 5432 es interno del contenedor de PostgreSQL. El proyecto `quantia-dev` usa su propio volumen. Verifica [la API](http://localhost:3000/api/health) después del arranque.

Si defines `PGHOST` o `PGPORT`, el arranque local omite Docker Compose. En ese caso configura también las credenciales de PostgreSQL, `PGDATABASE` y `ML_URL`. Para ejecutar directamente el servidor en modo desarrollo con servicios externos puedes usar `npm run dev:external`.

**Terminal 2 · Frontend**

```sh
cd frontend
npm ci
npm run dev
```

Para probar el registro de señales, las alertas y el cierre anticipado, configura las variables de conexión de PostgreSQL del backend y ejecuta `npx tsx --test src/*.integration.ts` desde `backend`. Las pruebas utilizan tablas temporales y la venta se simula sin contactar al bróker.

Abre [el panel de desarrollo](http://localhost:5173). Vite reenvía la API y WebSocket al backend local del puerto 3000.

Usa Ctrl+C en cada terminal para detener su proceso. Desde `backend`, ejecuta `npm run dev:stop` para detener también PostgreSQL y el motor de IA de desarrollo sin borrar sus datos.

## Alcance

Las fuentes externas de News Monitor, Earnings Analyst y Pelosi Tracker no alimentan al bot ni a los modelos. El adaptador de IQ Option solo declara su estado desconectado. Deriv se conecta únicamente a cuentas DEMO. La carpeta de producción mantiene la ejecución real deshabilitada. LSTM, datos externos, noticias, optimización con Optuna, Redis y registro de modelos con MLflow quedan para fases posteriores.
