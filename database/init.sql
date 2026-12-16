SELECT EXISTS(SELECT FROM pg_available_extensions WHERE name='timescaledb') AS use_timescale \gset
\if :use_timescale
CREATE EXTENSION IF NOT EXISTS timescaledb;
\endif
CREATE TABLE account (
  id int PRIMARY KEY CHECK (id=1),
  epoch int NOT NULL,
  settings jsonb NOT NULL,
  bot jsonb,
  stopped boolean DEFAULT false NOT NULL
);
CREATE TABLE candles (
  symbol text NOT NULL, period int NOT NULL, ts bigint NOT NULL,
  open double precision, high double precision, low double precision, close double precision, volume int,
  PRIMARY KEY(symbol,period,ts)
);
\if :use_timescale
SELECT create_hypertable('candles','ts',chunk_time_interval => 604800::bigint);
\endif
CREATE TABLE trades (
  id serial PRIMARY KEY, symbol text NOT NULL, period int NOT NULL,
  side text NOT NULL CHECK (side IN ('BUY','SELL')), stake numeric NOT NULL CHECK(stake>0),
  entry double precision NOT NULL, started int NOT NULL, expiry int NOT NULL,
  profit numeric, sample boolean DEFAULT false NOT NULL,
  UNIQUE(symbol,period,started)
);
CREATE TABLE audit (
  id serial PRIMARY KEY, at timestamptz DEFAULT now(), event text NOT NULL, details jsonb
);
INSERT INTO account(id, epoch, settings)
VALUES (1, floor(extract(epoch from now())/3600)*3600,
'{"trees":60,"depth":4,"enabled":["XGBoost","LightGBM","Random Forest"],"threshold":0.55,"stake":10,"maxLoss":100,"maxOpen":3,"exposure":5}');
-- Illustrative account history, independent of the live model.
INSERT INTO trades(symbol,period,side,stake,entry,started,expiry,profit,sample)
SELECT (ARRAY['EUR/USD','GBP/USD','USD/JPY','AUD/USD'])[1+i%4], 5,
       CASE WHEN i%5 IN (0,2,3) THEN 'BUY' ELSE 'SELL' END, 10,
       (ARRAY[1.086,1.274,151.43,0.664])[1+i%4]+sin(i)*.001,
       t, t+300, CASE WHEN row_number() OVER (ORDER BY md5(i::text))<=84 THEN 8 ELSE -10 END, true
FROM generate_series(0,127) i, LATERAL (SELECT floor(extract(epoch FROM now())/60)*60-900-i*4720 + round(17900*sin(i*0.21)) AS t) times;
INSERT INTO audit(event) VALUES ('Simulador local inicializado con historial de ejemplo');
