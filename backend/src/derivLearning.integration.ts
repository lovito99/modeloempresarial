import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { db, periodProfits } from './store.js'
import { evaluate, recordPrediction } from './derivLearning.js'
import { triggerAlerts } from './derivWorkspace.js'

// Run explicitly against PostgreSQL. Only session-local tables are visible in this transaction.
test('Deriv conserva la primera señal, evalúa el cierre exacto y dispara cada alerta una vez', async () => {
  const c = await db.connect()
  try {
    await c.query(`BEGIN;
      SET LOCAL search_path = pg_temp;
      CREATE TEMP TABLE deriv_predictions(symbol text,period int,ts bigint,run_id int,side text,confidence float8,
        actual text,evaluated_at timestamptz,PRIMARY KEY(symbol,period,ts));
      CREATE TEMP TABLE market_candles(source text,symbol text,period int,ts bigint,high float8,low float8,close float8);
      CREATE TEMP TABLE deriv_alerts(id int,symbol text,condition text,price float8,created timestamptz,
        triggered_at timestamptz,triggered_price float8);
      CREATE TEMP TABLE audit(event text,details jsonb);`)
    const now = Math.floor(Date.now() / 1000)
    const forecast = { symbol: 'frxEURUSD', period: 1, last: now - 75, runId: 1, side: 'BUY', confidence: 68 }
    await recordPrediction(forecast, c)
    await recordPrediction({ ...forecast, runId: 2, side: 'SELL' }, c)
    await recordPrediction({ ...forecast, last: now - 130 }, c)
    await recordPrediction({ ...forecast, last: now - 5 }, c)
    assert.deepEqual((await c.query('SELECT run_id,side FROM deriv_predictions')).rows, [
      { run_id: 1, side: 'BUY' },
    ])
    await c.query(`INSERT INTO deriv_predictions(symbol,period,ts) VALUES ('X',1,60),('X',1,120),('X',1,180),('X',1,240);
      INSERT INTO market_candles VALUES ('deriv','X',1,60,101,99,100),('deriv','X',1,120,102,100,101),
        ('deriv','X',1,180,101,99,100),('deriv','X',1,240,101,99,100.01),
        ('synthetic','X',1,300,110,100,109),('deriv','X',1,360,110,100,109);
      INSERT INTO deriv_alerts VALUES (1,'X','above',108,to_timestamp(250)),(2,'X','below',100,to_timestamp(241))`)
    await evaluate(c)
    const labels = await c.query("SELECT actual FROM deriv_predictions WHERE symbol='X' ORDER BY ts")
    assert.deepEqual(
      labels.rows.map((r) => r.actual),
      ['BUY', 'SELL', 'HOLD', null],
    )
    assert.equal(await triggerAlerts(c), true)
    assert.equal(await triggerAlerts(c), false)
    assert.deepEqual((await c.query('SELECT triggered_price FROM deriv_alerts ORDER BY id')).rows, [
      { triggered_price: 109 },
      { triggered_price: null },
    ])
    assert.equal((await c.query('SELECT * FROM audit')).rowCount, 1)
  } finally {
    await c.query('ROLLBACK')
    c.release()
  }
})

after(() => db.end())

test('Lima inicia día, semana y mes a las 05:00 UTC cuando el día 1 es lunes', async () => {
  const periods = periodProfits.replaceAll('now()', "TIMESTAMPTZ '2026-06-01 05:10:00+00'")
  const { rows } = await db.query(
    `SELECT ${periods} FROM (VALUES
      (extract(epoch FROM timestamptz '2026-06-01 04:59:59+00'),100::numeric),
      (extract(epoch FROM timestamptz '2026-06-01 05:00:00+00'),2::numeric)
    ) AS trades(expiry,profit)`,
    ['America/Lima'],
  )
  assert.deepEqual(rows[0], {daily: 2, weekly: 2, monthly: 2})
})
