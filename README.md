# Angelo · AI Trading Platform

Terminal local de simulación para una sola cuenta. Usa precios **sintéticos** y un historial ilustrativo. No accede a IQ Option, no recibe credenciales y no tiene ejecución real.

## Inicio rápido

### Archivos de configuración

| Archivo | Lo lee | Contenido |
| --- | --- | --- |
| `.env` (raíz) | Docker Compose | `PORT`, `POSTGRES_PASSWORD`, `FINNHUB_API_KEY` (motor de IA) |
| `backend/.env` | Backend (Docker vía `env_file`, y `npm run dev`) | Deriv: `DERIV_APP_ID`, `DERIV_REDIRECT_URI`, `DERIV_TOKEN`, límites y recolección de datos |
| `frontend/.env` | Vite (`npm run dev`) | `BACKEND_URL` y `DEV_PORT`. Sin secretos: no se incluye en la imagen y no llega al navegador |

Cada uno tiene su `.env.example`. Copia el ejemplo, quita `.example` y completa los valores. Git ignora los tres `.env`.


Con Docker y Docker Compose, desde esta carpeta, ejecuta

```sh
docker compose up -d --build
docker compose ps
```

Abre [la terminal](http://127.0.0.1:8088). Para cambiar el puerto, define `PORT` antes del arranque. Para detener los servicios conservando el volumen de datos, usa `docker compose down`. Los registros se consultan con `docker compose logs -f backend ml`.

El frontend se compila con [Node de Chainguard](https://images.chainguard.dev/directory/image/node/overview) y se sirve con [Nginx de Chainguard](https://images.chainguard.dev/directory/image/nginx/overview) en el puerto interno 8080. Las dos imágenes se fijan por SHA-256 en `frontend/Dockerfile`. Para incorporar una actualización hay que cambiar el identificador correspondiente y reconstruir el frontend con `docker compose up -d --build --no-deps frontend`.

El panel se publica solo en la interfaz local. No incluye autenticación ni separación de usuarios. Todas las pestañas comparten la cuenta. Si se cambia `POSTGRES_PASSWORD`, debe configurarse antes de inicializar la base. El valor predeterminado es exclusivo de el simulador local.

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
| `GET /api/deriv/symbols` | Divisas e índices sintéticos activos |
| `GET /api/deriv/candles?symbol&period` | Últimas 240 velas reales |
| `POST /api/deriv/order` | Compra con confirmación: `{symbol, side, stake, minutes, confirm: true}` |
| `GET /api/deriv/trades` | Contratos guardados en `broker_trades` |

Los contratos se guardan en la tabla `broker_trades`, separada del saldo del simulador. El ciclo del backend consulta cada 10 s los contratos vencidos y registra su resultado. Cada orden respeta la parada de emergencia, el límite de operaciones simultáneas de **Riesgo** y `DERIV_MAX_STAKE`. El token nunca se envía al navegador: el de OAuth se guarda en `broker_auth` de la base local y el PAT solo vive en el entorno del backend. Las divisas cierran el fin de semana; los índices sintéticos operan 24/7. El bot del simulador no opera en Deriv.

## Datos reales y modelado

La pestaña **Datos reales** guarda precios reales de Deriv y entrena los modelos con ellos. La recolección usa el WebSocket **público** de Deriv (`wss://api.derivws.com/trading/v1/options/ws/public`), así que no necesita cuenta ni inicio de sesión.

- **Recolección** (`backend/src/marketdata.ts`): al arrancar y luego cada minuto, el backend pide `ticks_history` (`style: candles`) para cada activo seguido en los 5 intervalos. Primero completa las velas nuevas y después retrocede página a página hasta `DERIV_FEED_DEPTH` velas (5,000 por defecto). Solo se guardan velas **cerradas** y alineadas al intervalo. Cada pasada hace como máximo 30 peticiones.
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
| `account`, `trades`, `alerts`, `audit` | Simulador local (sin cambios) |
| `broker_trades`, `broker_auth` | Contratos y sesión de Deriv DEMO |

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

## Primera simulación

1. En **Terminal**, selecciona un par y un intervalo. El gráfico muestra hasta 240 velas cerradas en UTC. El porcentaje junto al precio compara los últimos 72 intervalos. Puedes ocultar las medias y el volumen con el botón de indicadores.
2. En **Modelos IA**, elige clasificadores, cantidad de árboles, profundidad base y confianza mínima. **Entrenar y aplicar** actualiza la configuración compartida. La precisión compara tres clases en las 150 muestras finales de validación. Es distinta de la tasa de operaciones ganadas.
3. En **Backtesting**, elige de 150 a 600 velas de prueba, el retorno, la comisión fija y el importe. El motor reentrena en tres ventanas de historial creciente y evalúa cada bloque posterior. La curva representa el resultado acumulado en dólares. Estas pruebas no modifican el saldo ni aplican los límites de la cuenta.
4. En **Riesgo**, configura el importe fijo, las pérdidas diarias, el máximo de operaciones abiertas y la exposición. La calculadora es independiente de la configuración del bot.
5. En **Terminal**, pulsa **Iniciar bot** y confirma la simulación. La primera decisión llega al siguiente cierre. Al elegir 1m se evalúa cada minuto. Cambiar de gráfico no mueve el bot. El proceso continúa aunque se cierre la pestaña. **Detener bot** cancela nuevas entradas. **Parada de emergencia** también exige desbloqueo manual. Las operaciones pendientes se liquidan al vencimiento o al recuperar el servicio.
6. En **Econometría**, elige activo, intervalo y horizonte (1 a 20 velas). El motor compara por AIC modelos AR, MA y ARMA sobre los rendimientos logarítmicos y ARIMA(p,1,q) sobre el log-precio, y estima la volatilidad con GARCH, GJR-GARCH y EGARCH (t de Student) sobre los residuos del modelo elegido. Muestra el pronóstico con banda aproximada del 95%, las pruebas ADF, los diagnósticos de residuos y un backtest walk-forward a una vela frente a la dirección más frecuente. El primer cálculo tarda unos segundos y se reutiliza hasta el siguiente cierre. Este estudio no alimenta al bot.
7. En **Operaciones**, filtra por origen para aislar las decisiones del bot y descarga el CSV. La campana muestra los últimos 100 eventos de auditoría.

## Skills

La pestaña **Skills** reúne 11 herramientas. Las marcadas como *real* consultan fuentes públicas externas; las demás trabajan solo con el simulador local.

| # | Skill | Qué hace |
| --- | --- | --- |
| 01 | Chart Scanner | Analiza los 4 pares en los 5 intervalos con medias, MACD, RSI, ADX, ATR y Bollinger, y los ordena por puntuación técnica. Al pulsar una fila se abre en la terminal. |
| 02 | News Monitor *(real)* | Muestra titulares de los últimos 7 días del RSS de Google Noticias con un tono alcista o bajista estimado por palabras clave. |
| 03 | Entry Timer | Cuenta atrás hasta el cierre de la vela y lista de comprobación: señal, precisión, escáner, RSI, límites y ventana de 15 s. |
| 04 | Exit Planner | Seguimiento de las operaciones abiertas hasta su vencimiento y niveles de stop y objetivo calculados por ATR. |
| 05 | Time Machine | Reentrena los modelos con los datos disponibles en un momento pasado (hasta 7 días antes del inicio de la cuenta) y compara su señal con lo que ocurrió después. |
| 06 | Risk Manager | Tasa de acierto frente al punto de equilibrio, esperanza, factor de beneficio, caída máxima, rachas, Kelly y uso de cada límite. |
| 07 | Budget Manager | Objetivo diario, pérdida semanal máxima y presupuesto mensual en UTC. Al alcanzarse se bloquean nuevas entradas del bot y manuales. Con 0 la regla queda desactivada. |
| 08 | Order Executor | Órdenes manuales de compra o venta en el simulador local, con confirmación y los mismos límites que el bot. Sin dinero real. |
| 09 | Price Alerts | Alertas de precio sobre el cierre de 1 minuto, con un máximo de 20 activas. Se registran en la campana y, si das permiso, como notificación del navegador. |
| 10 | Earnings Analyst *(real)* | BPA real frente al estimado, tasa de sorpresas y calendario de los próximos 7 días. Usa la API de Finnhub y requiere `FINNHUB_API_KEY`. |
| 11 | Pelosi Tracker *(real)* | Operaciones declaradas en los Periodic Transaction Reports oficiales de la Cámara de EE. UU. Busca por apellido. Las operaciones se declaran hasta 45 días después de realizarse. |

Para Earnings Analyst, crea una clave gratuita en [Finnhub](https://finnhub.io), copia `.env.example` como `.env`, completa `FINNHUB_API_KEY` y ejecuta `docker compose up -d ml`. Si una fuente externa falla, el skill muestra el error y nunca inventa datos. El resto de la terminal sigue funcionando sin conexión.

## Datos y comportamiento

- La cuenta parte de USD 10,000 y trae 128 operaciones de ejemplo. Estas cuentan en las estadísticas y en el resultado diario. El historial de ejemplo no procede de los modelos. Los gráficos pequeños resumen saldo acumulado, beneficio móvil de 12 operaciones, actividad por bloques de 8 horas y acierto acumulado.
- El generador de minutos usa semillas fijas por activo y el reloj se ancla al inicio de la hora en que se creó la cuenta. Las series de 5, 15, 30 y 60 minutos se agregan desde el mismo historial. Esta versión limita el reloj simulado a 366 días por cuenta.
- Los indicadores se calculan sobre 1,800 velas. La clase de entrenamiento depende del movimiento de la vela siguiente y de una banda del 8% del rango de la vela actual. La última vela no tiene etiqueta. Para la inferencia final se entrena con las 1,799 muestras etiquetadas. Los modelos viven en memoria durante el cálculo y la API guarda en caché los resultados por configuración y cierre.
- La señal promedia las probabilidades de las tres clases con el mismo peso por modelo. El bot espera si la probabilidad máxima queda por debajo del umbral. Los porcentajes de confianza no están calibrados contra mercados reales.
- Cada operación dura una vela. Un acierto suma el 80% del importe, un fallo o empate pierde el importe. El simulador no aplica comisiones ni deslizamiento. El límite diario empieza a las 00:00 UTC y reserva el importe en riesgo. No hay Martingala.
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

Espera el mensaje de inicio y verifica [la API](http://localhost:3000/api/health). El comando levanta automáticamente PostgreSQL y FastAPI con Docker Compose en los puertos locales 18082 y 18081. El proyecto `quantia-dev` usa su propio simulador y su propio volumen para que no haya dos procesos ejecutando el mismo bot. Si ya tienes dependencias externas configuradas con las variables de PostgreSQL y `ML_URL`, usa `npm run dev:external`.

**Terminal 2 · Frontend**

```sh
cd frontend
npm ci
npm run dev
```

Abre [el panel de desarrollo](http://localhost:5173). Vite reenvía la API y WebSocket al backend local del puerto 3000.

Usa Ctrl+C en cada terminal para detener su proceso. Desde `backend`, ejecuta `npm run dev:stop` para detener también PostgreSQL y el motor de IA de desarrollo sin borrar sus datos.

## Alcance

Las fuentes externas de News Monitor, Earnings Analyst y Pelosi Tracker no alimentan al bot ni a los modelos. El adaptador de IQ Option solo declara su estado desconectado. Deriv se conecta únicamente a cuentas DEMO. La carpeta de producción mantiene la ejecución real deshabilitada. LSTM, datos externos, noticias, optimización con Optuna, Redis y registro de modelos con MLflow quedan para fases posteriores.
