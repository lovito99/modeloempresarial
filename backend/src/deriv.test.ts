import { test } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import {
  Deriv,
  DerivError,
  authorizeUrl,
  chooseDemo,
  derivConfig,
  exchangeCode,
  pkce,
  settlement,
  type OptionsAccount,
} from '../../broker-adapters/deriv/index.js'

const demo: OptionsAccount = {
  account_id: 'DOT1',
  balance: 10000,
  currency: 'USD',
  group: 'row',
  status: 'active',
  account_type: 'demo',
}
const real: OptionsAccount = { ...demo, account_id: 'ROT1', account_type: 'real' }

test('configuration requires the app id; the token is optional', () => {
  assert.equal(derivConfig({}), null)
  assert.equal(derivConfig({ DERIV_APP_ID: '1' })!.token, undefined)
  const c = derivConfig({ DERIV_APP_ID: '1', DERIV_TOKEN: 't', DERIV_MAX_STAKE: '5000' })!
  assert.equal(c.maxStake, 1000)
  assert.equal(derivConfig({ DERIV_APP_ID: '1', DERIV_TOKEN: 't' })!.maxStake, 10)
})

test('only demo accounts are chosen', () => {
  assert.equal(chooseDemo([real, demo]).account_id, 'DOT1')
  assert.throws(() => chooseDemo([real]), DerivError)
  assert.throws(() => chooseDemo([real, demo], 'ROT1'), /DEMO/)
  assert.equal(chooseDemo([real, demo], 'DOT1').account_id, 'DOT1')
})

test('settlement waits for a final status', () => {
  assert.equal(settlement({ contract_id: 1, status: 'open', is_sold: 0, profit: '1.5' }), null)
  assert.deepEqual(settlement({ contract_id: 1, status: 'won', is_sold: 1, profit: '8.456' }), {
    profit: 8.46,
    status: 'won',
  })
  assert.deepEqual(settlement({ contract_id: 1, status: 'lost', is_sold: 1, profit: '-10' }), {
    profit: -10,
    status: 'lost',
  })
})

/** Minimal in-memory Deriv: REST through fetch, WebSocket through a fake class. */
function fakeDeriv(otpUrl = 'wss://api.derivws.com/trading/v1/options/ws/demo?otp=abc', status = 200) {
  const sent: any[] = []
  const headers: Record<string, string>[] = []
  const http = (async (url: string, init: RequestInit) => {
    headers.push(init.headers as Record<string, string>)
    const body = url.endsWith('/otp') ? { data: { url: otpUrl } } : { data: [real, demo] }
    return new Response(JSON.stringify(body), { status })
  }) as typeof fetch
  class FakeSocket extends EventTarget {
    static OPEN = 1
    readyState = 1
    constructor(readonly url: URL) {
      super()
      setTimeout(() => this.dispatchEvent(new Event('open')))
    }
    send(raw: string) {
      const m = JSON.parse(raw)
      sent.push(m)
      const reply = m.proposal
        ? { proposal: { id: 'p'.repeat(32), ask_price: 10, payout: 19.5, spot: 1.1 } }
        : m.buy
          ? {
              buy: {
                contract_id: 77,
                buy_price: 10,
                payout: 19.5,
                balance_after: 9990,
                purchase_time: 100,
                start_time: 100,
                longcode: 'x',
                transaction_id: 1,
              },
            }
          : m.balance
            ? { balance: { balance: 10000, currency: 'USD', loginid: 'DOT1' } }
            : { error: { code: 'X', message: 'no soportado' } }
      const event = new MessageEvent('message', { data: JSON.stringify({ ...reply, req_id: m.req_id }) })
      setTimeout(() => this.dispatchEvent(event))
    }
    close() {
      this.readyState = 3
      this.dispatchEvent(new Event('close'))
    }
  }
  const config: { appId: string; token?: string; maxStake: number } = { appId: '123', token: 'secret', maxStake: 10 }
  return { d: new Deriv(config, http, FakeSocket as unknown as typeof WebSocket), sent, headers }
}

test('rest calls send the bearer token and app id', async () => {
  const { d, headers } = fakeDeriv()
  await d.balance()
  assert.equal(headers[0].Authorization, 'Bearer secret')
  assert.equal(headers[0]['Deriv-App-ID'], '123')
  assert.equal(d.account?.account_id, 'DOT1')
  d.close()
})

test('buy asks a Rise/Fall proposal and pays at most its ask price', async () => {
  const { d, sent } = fakeDeriv()
  const r = await d.buy({ symbol: 'frxEURUSD', side: 'SELL', stake: 10, minutes: 5 })
  assert.equal(r.contract_id, 77)
  const [proposal, buy] = sent
  assert.equal(proposal.contract_type, 'PUT')
  assert.equal(proposal.underlying_symbol, 'frxEURUSD')
  assert.equal(proposal.duration_unit, 'm')
  assert.deepEqual({ buy: buy.buy, price: buy.price }, { buy: 'p'.repeat(32), price: 10 })
  d.close()
})

test('stake above the cap is refused before contacting Deriv', async () => {
  const { d, sent } = fakeDeriv()
  await assert.rejects(d.buy({ symbol: 'R_100', side: 'BUY', stake: 11, minutes: 1 }), /máximo/)
  assert.equal(sent.length, 0)
})

test('a non-demo socket URL is refused', async () => {
  const { d } = fakeDeriv('wss://api.derivws.com/trading/v1/options/ws/real?otp=abc')
  await assert.rejects(d.balance(), /no es DEMO/)
})

test('Deriv errors reach the caller with their message', async () => {
  const { d } = fakeDeriv()
  await assert.rejects(d.send({ ticks_history: 'R_100' }), /no soportado/)
  d.close()
})

test('PKCE uses S256 over a 43-128 character verifier', () => {
  const { verifier, challenge, state } = pkce()
  assert.match(verifier, /^[A-Za-z0-9_-]{43,128}$/)
  assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'))
  assert.notEqual(pkce().state, state)
})

test('authorization URL carries the OAuth parameters', () => {
  const c = { appId: 'app1', redirectUri: 'http://localhost:8088/api/deriv/callback', maxStake: 10 }
  const url = new URL(authorizeUrl(c, 'ch', 'st'))
  assert.equal(url.origin + url.pathname, 'https://auth.deriv.com/oauth2/auth')
  const q = Object.fromEntries(url.searchParams)
  assert.deepEqual(q, {
    response_type: 'code',
    client_id: 'app1',
    redirect_uri: c.redirectUri,
    scope: 'trade',
    state: 'st',
    code_challenge: 'ch',
    code_challenge_method: 'S256',
  })
  assert.equal(new URL(authorizeUrl(c, 'ch', 'st', true)).searchParams.get('prompt'), 'registration')
  assert.throws(() => authorizeUrl({ appId: 'a', maxStake: 1 }, 'c', 's'), /DERIV_REDIRECT_URI/)
})

test('code exchange posts a form and keeps the expiry', async () => {
  let seen: { url: string; body: string } | undefined
  const http = (async (url: string, init: RequestInit) => {
    seen = { url, body: String(init.body) }
    return new Response(JSON.stringify({ access_token: 'ory_at_x', expires_in: 2592000, token_type: 'Bearer' }))
  }) as typeof fetch
  const c = { appId: 'app1', redirectUri: 'http://localhost/cb', maxStake: 10 }
  const t = await exchangeCode(c, 'CODE', 'VERIFIER', http)
  assert.equal(seen!.url, 'https://auth.deriv.com/oauth2/token')
  const form = new URLSearchParams(seen!.body)
  assert.equal(form.get('grant_type'), 'authorization_code')
  assert.equal(form.get('code_verifier'), 'VERIFIER')
  assert.equal(form.get('client_secret'), null)
  assert.equal(t.kind, 'oauth')
  assert.ok(t.expires! > Date.now() / 1000 + 2591000)
})

test('OAuth calls omit Deriv-App-ID and a 401 ends the session', async () => {
  const { d, headers } = fakeDeriv(undefined, 401)
  let forgotten = false
  d.onUnauthorized = () => (forgotten = true)
  d.setToken({ value: 'ory_at_x', kind: 'oauth', expires: null })
  await assert.rejects(d.balance(), /Vuelve a iniciar sesión/)
  assert.equal(headers[0].Authorization, 'Bearer ory_at_x')
  assert.equal(headers[0]['Deriv-App-ID'], undefined)
  assert.ok(forgotten)
})

test('without a token nothing is sent to Deriv', async () => {
  const { d, headers } = fakeDeriv()
  ;(d.config as { token?: string }).token = undefined
  d.setToken(null)
  assert.equal(d.authenticated, false)
  await assert.rejects(d.balance(), /Inicia sesión/)
  assert.equal(headers.length, 0)
})

test('an expired token counts as signed out', () => {
  const { d } = fakeDeriv()
  d.setToken({ value: 'x', kind: 'oauth', expires: Math.floor(Date.now() / 1000) - 1 })
  assert.equal(d.authenticated, false)
})

test('only aligned, closed candles are stored', async () => {
  const { closedCandles } = await import('../../broker-adapters/deriv/index.js')
  const raw = [
    { epoch: 1000 * 300 + 17, open: 1, high: 1, low: 1, close: 1 }, // partial first candle
    { epoch: 1001 * 300, open: 1, high: 2, low: 1, close: 2 },
    { epoch: 1002 * 300, open: 2, high: 3, low: 2, close: 3 }, // still open at `now`
  ]
  const out = closedCandles(raw, 5, 1002 * 300 + 100)
  assert.deepEqual(out.map((c) => c.time), [1001 * 300])
})
