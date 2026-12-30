import assert from 'node:assert/strict'
import { test } from 'node:test'
import { db } from './store.js'

// Only temporary tables and a fake broker. No credentials or WebSocket are used.
test('DEMO sales are account-scoped and settle exactly once, including recovered sales', async (t) => {
  process.env.DERIV_APP_ID = 'test'
  process.env.DERIV_TOKEN = 'test'
  const { deriv, derivSale, sellContract, trades } = await import('./deriv.js')
  assert.ok(deriv)
  t.mock.method(deriv, 'connect', async () => undefined)
  deriv.account = { account_type: 'demo', account_id: 'DOT1', status: 'active', group: 'row', balance: 100, currency: 'USD' }
  const sell = t.mock.method(deriv, 'sell', async () => 0.69)
  t.mock.method(deriv, 'contract', async (contract_id: number) => contract_id === 12
    ? { contract_id, status: 'sold', profit: '0.23', is_sold: 1 }
    : { contract_id, status: 'open', bid_price: '0.68', is_valid_to_sell: 1 })
  const c = await db.connect()
  try {
    await c.query(`BEGIN;
      SET LOCAL search_path = pg_temp;
      CREATE TEMP TABLE audit(event text, details jsonb);
      CREATE TEMP TABLE broker_trades(
        id serial, account_id text, contract_id bigint, expiry int, buy_price numeric DEFAULT 1,
        broker text DEFAULT 'deriv', status text DEFAULT 'open', profit numeric, closed_at int
      );
      INSERT INTO broker_trades(account_id,contract_id,expiry)
      SELECT account_id,id,extract(epoch FROM now())::int + seconds
      FROM (VALUES ('DOT1',25682446859,600),('DOT1',12,600),('DOT2',13,600),('DOT1',14,-30))
      AS rows(account_id,id,seconds);`)
    t.mock.method(db, 'query', c.query.bind(c))
    const order = { contractId: 25682446859, minimum: 0.68, confirm: true } as const
    assert.equal(derivSale.safeParse({ ...order, confirm: false }).success, false)
    assert.equal(derivSale.safeParse({ ...order, minimum: 0 }).success, false)
    await assert.rejects(sellContract({ ...order, contractId: 13 }), /no está abierto/)
    await assert.rejects(sellContract({ ...order, contractId: 14 }), /no está abierto/)
    const rows = await trades()
    assert.equal(rows.length, 3)
    assert.equal(rows.find(r => Number(r.contract_id) === order.contractId).bid, 0.68)
    assert.equal(rows.find(r => Number(r.contract_id) === 12).profit, 0.23)
    const pending = sellContract(order)
    await assert.rejects(sellContract(order), /cerrando/)
    assert.equal((await pending).profit, -0.31)
    await assert.rejects(sellContract(order), /no está abierto/)
    assert.equal(sell.mock.callCount(), 1)
    const closed = (await c.query("SELECT * FROM broker_trades WHERE status='sold' ORDER BY id")).rows
    assert.equal(closed.length, 2)
    assert.equal(closed[0].profit, -0.31)
    assert.ok(closed[0].closed_at < closed[0].expiry)
    assert.equal((await c.query('SELECT * FROM audit')).rowCount, 2)
  } finally {
    await c.query('ROLLBACK')
    c.release()
    await db.end()
  }
})
