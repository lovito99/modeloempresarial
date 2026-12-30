/**
 * Deriv Options API (https://developers.deriv.com), DEMO accounts only.
 *
 * Flow: REST lists the user's options accounts -> REST issues a one-time password (OTP) for the
 * demo account -> a WebSocket opened with that OTP carries balance, prices and contracts.
 * The OTP is single-use and valid for 120 s, so every (re)connection asks for a new one.
 * Real accounts are refused on purpose: this project never moves real money.
 */
import { createHash, randomBytes } from 'node:crypto'

export const REST = 'https://api.derivws.com'
export const AUTH = 'https://auth.deriv.com/oauth2'

/** token: optional Personal Access Token. Without it the user signs in with OAuth. */
export type DerivConfig = {
  appId: string
  token?: string
  redirectUri?: string
  accountId?: string
  maxStake: number
}
export type Token = { value: string; kind: 'oauth' | 'pat'; expires: number | null }
export type OptionsAccount = {
  account_id: string
  balance: number
  currency: string
  group: string
  status: 'active' | 'inactive'
  account_type: 'demo' | 'real'
}
export type Candle = { time: number; open: number; high: number; low: number; close: number }
export type OpenContract = {
  contract_id: number
  is_sold?: 0 | 1
  is_expired?: 0 | 1
  is_valid_to_sell?: 0 | 1
  bid_price?: string | number | null
  sell_time?: number
  status?: 'open' | 'sold' | 'won' | 'lost' | 'cancelled' | null
  profit?: string | number
  sell_price?: string | number | null
  buy_price?: string | number
  entry_spot?: string | number | null
  date_expiry?: number
}
export type Receipt = {
  contract_id: number
  buy_price: number
  payout: number
  balance_after: number
  purchase_time: number
  start_time: number
  longcode: string
  transaction_id: number
}

/** A Deriv error whose message is safe to show to the user. */
export class DerivError extends Error {}
export class OrderInputError extends DerivError {}

type ContractSpec = {
  contract_type: string
  expiry_type: string
  min_contract_duration: string
  max_contract_duration: string
}

function durationSeconds(value: string) {
  const match = /^(\d+)(s|m|h|d)$/.exec(value)
  if (!match) return NaN
  const units: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 }
  return Number(match[1]) * units[match[2]]
}

/** Intersect Deriv's time-based contracts with Angelo's whole-minute range. */
export function allowedMinutes(contracts: ContractSpec[]) {
  const options = { BUY: new Set<number>(), SELL: new Set<number>() }
  for (const c of contracts) {
    if (c.expiry_type !== 'intraday' || !['CALL', 'PUT'].includes(c.contract_type)) continue
    const min = Math.max(1, Math.ceil(durationSeconds(c.min_contract_duration) / 60))
    const max = Math.min(60, Math.floor(durationSeconds(c.max_contract_duration) / 60))
    const side = c.contract_type === 'CALL' ? 'BUY' : 'SELL'
    for (let m = min; m <= max; m++) options[side].add(m)
  }
  return { BUY: [...options.BUY].sort((a, b) => a - b), SELL: [...options.SELL].sort((a, b) => a - b) }
}

/** Reads the configuration from the environment. Null when DERIV_APP_ID is missing. */
export function derivConfig(env: Record<string, string | undefined> = process.env): DerivConfig | null {
  const appId = env.DERIV_APP_ID?.trim()
  if (!appId) return null
  const maxStake = Number(env.DERIV_MAX_STAKE ?? 10)
  return {
    appId,
    token: env.DERIV_TOKEN?.trim() || undefined,
    redirectUri: env.DERIV_REDIRECT_URI?.trim() || undefined,
    accountId: env.DERIV_ACCOUNT_ID?.trim() || undefined,
    maxStake: Number.isFinite(maxStake) && maxStake > 0 ? Math.min(maxStake, 1000) : 10,
  }
}

/** Picks the active demo account. Never returns a real account. */
export function chooseDemo(accounts: OptionsAccount[], accountId?: string) {
  const demo = accounts.filter((a) => a.account_type === 'demo' && a.status === 'active')
  if (accountId) {
    const wanted = accounts.find((a) => a.account_id === accountId)
    if (!wanted) throw new DerivError(`La cuenta ${accountId} no existe en este usuario de Deriv`)
    if (wanted.account_type !== 'demo')
      throw new DerivError('Solo se permiten cuentas DEMO de Deriv. Revisa DERIV_ACCOUNT_ID.')
    if (wanted.status !== 'active') throw new DerivError(`La cuenta ${accountId} está inactiva`)
    return wanted
  }
  if (!demo.length) throw new DerivError('El usuario de Deriv no tiene una cuenta DEMO activa')
  return demo[0]
}

/** Final result of a contract, or null while it is still running. */
export function settlement(c: OpenContract) {
  const done = c.is_sold === 1 || ['won', 'lost', 'sold', 'cancelled'].includes(c.status ?? '')
  if (!done) return null
  if (c.profit == null || c.profit === '') return null
  const profit = Number(c.profit)
  if (!Number.isFinite(profit)) return null
  return { profit: Math.round(profit * 100) / 100, status: c.status && c.status !== 'open' ? c.status : 'sold' }
}

/** Never use a zero bid as a limit. Deriv treats price=0 as a market sale. */
export function resaleBid(c: OpenContract, expiry: number) {
  if (c.status !== 'open' || c.is_sold || c.is_expired || c.is_valid_to_sell !== 1) return null
  if (Math.min(expiry, c.date_expiry ?? expiry) <= Date.now() / 1000) return null
  const price = Number(c.bid_price)
  return Number.isFinite(price) && price > 0 ? price : null
}

/** PKCE pair and state for one sign-in (RFC 7636, S256). */
export function pkce() {
  const verifier = randomBytes(48).toString('base64url') // 64 unreserved characters
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge, state: randomBytes(16).toString('hex') }
}

export function authorizeUrl(c: DerivConfig, challenge: string, state: string, signup = false) {
  if (!c.redirectUri) throw new DerivError('Define DERIV_REDIRECT_URI para iniciar sesión con Deriv')
  const q = new URLSearchParams({
    response_type: 'code',
    client_id: c.appId,
    redirect_uri: c.redirectUri,
    scope: 'trade',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  })
  if (signup) q.set('prompt', 'registration')
  return `${AUTH}/auth?${q}`
}

/** Exchanges the single-use authorization code. Must run on the server, never in the browser. */
export async function exchangeCode(c: DerivConfig, code: string, verifier: string, http: typeof fetch = fetch): Promise<Token> {
  let res: Response
  try {
    res = await http(`${AUTH}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: c.appId,
        code,
        code_verifier: verifier,
        redirect_uri: c.redirectUri ?? '',
      }),
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw new DerivError('No se pudo conectar con auth.deriv.com')
  }
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string }
  if (!res.ok || !body.access_token)
    throw new DerivError(body.error_description ?? `Deriv rechazó el inicio de sesión (${res.status})`)
  // Deriv issues no refresh token: when this expires the user signs in again.
  const expires = Number(body.expires_in) > 0 ? Math.floor(Date.now() / 1000) + Number(body.expires_in) : null
  return { value: body.access_token, kind: 'oauth', expires }
}

/** Minutes of this project mapped to Deriv candle widths in seconds. */
export const DERIV_PERIODS: readonly number[] = [1, 2, 3, 5, 10, 15, 30, 60, 120, 240, 480, 1440]
export const granularity = (period: number) => period * 60

type Pending = { resolve: (v: any) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
type RawCandle = { epoch: number; open: number; high: number; low: number; close: number }

export const PUBLIC_WS = 'wss://api.derivws.com/trading/v1/options/ws/public'

/** Request/response over one Deriv WebSocket, matched by req_id. Reconnects on demand. */
class Rpc {
  private ws: WebSocket | null = null
  private opening: Promise<WebSocket> | null = null
  private pending = new Map<number, Pending>()
  private seq = 0
  private ping: ReturnType<typeof setInterval> | undefined

  constructor(
    private url: () => Promise<URL>,
    private Socket: typeof WebSocket,
  ) {}

  get connected() {
    return this.ws?.readyState === this.Socket.OPEN
  }

  connect(): Promise<WebSocket> {
    if (this.connected) return Promise.resolve(this.ws!)
    this.opening ??= this.open().finally(() => (this.opening = null))
    return this.opening
  }

  private async open() {
    const ws = new this.Socket(await this.url())
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new DerivError('Tiempo de conexión agotado con Deriv')), 15000)
      ws.addEventListener('open', () => (clearTimeout(timer), resolve()), { once: true })
      ws.addEventListener('error', () => (clearTimeout(timer), reject(new DerivError('Error al abrir el WebSocket de Deriv'))), { once: true })
    })
    ws.addEventListener('message', (e) => this.receive(String(e.data)))
    ws.addEventListener('close', () => {
      if (this.ws === ws) this.ws = null
      clearInterval(this.ping)
      for (const p of this.pending.values()) (clearTimeout(p.timer), p.reject(new DerivError('Se cerró la conexión con Deriv')))
      this.pending.clear()
    })
    this.ws = ws
    // Keep the connection alive; ping is exempt from rate limits.
    clearInterval(this.ping)
    this.ping = setInterval(() => this.send({ ping: 1 }).catch(() => undefined), 30000)
    return ws
  }

  private receive(raw: string) {
    let msg: any
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    const p = this.pending.get(msg.req_id)
    if (!p) return
    this.pending.delete(msg.req_id)
    clearTimeout(p.timer)
    if (msg.error) p.reject(new DerivError(msg.error.message ?? msg.error.code ?? 'Error de Deriv'))
    else p.resolve(msg)
  }

  async send<T = any>(request: object, timeout = 15000): Promise<T> {
    const ws = await this.connect()
    const req_id = ++this.seq
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(req_id)
        reject(new DerivError('Deriv no respondió a tiempo'))
      }, timeout)
      this.pending.set(req_id, { resolve, reject, timer })
      ws.send(JSON.stringify({ ...request, req_id }))
    })
  }

  close() {
    clearInterval(this.ping)
    this.ws?.close()
    this.ws = null
  }
}

export type Instrument = {
  underlying_symbol: string
  underlying_symbol_name: string
  market: string
  submarket: string
  exchange_is_open: 0 | 1
  is_trading_suspended: 0 | 1
  pip_size: number
}

/**
 * Separates complete candles from the current, still changing quote.
 * Deriv returns the candle in progress last and may return a partial first candle.
 */
export function candleWindow(raw: RawCandle[], period: number, now = Math.floor(Date.now() / 1000)) {
  const g = granularity(period)
  const result = new Map<number, Candle>()
  for (const c of raw) {
    const time = Number(c.epoch)
    if (!Number.isSafeInteger(time) || time <= 0 || time % g || time > now) continue
    const open = +c.open, high = +c.high, low = +c.low, close = +c.close
    if (![open, high, low, close].every((n) => Number.isFinite(n) && n > 0)) continue
    if (low > Math.min(open, close) || high < Math.max(open, close)) continue
    result.set(time, { time, open, high, low, close })
  }
  const currentTime = Math.floor(now / g) * g
  const current = result.get(currentTime) ?? null
  result.delete(currentTime)
  return { closed: [...result.values()].sort((a, b) => a.time - b.time), current }
}

export function closedCandles(raw: RawCandle[], period: number, now = Math.floor(Date.now() / 1000)): Candle[] {
  return candleWindow(raw, period, now).closed
}

/** Public market data: no account, no token. Used to collect real candles. */
export class DerivFeed {
  private rpc: Rpc
  constructor(Socket: typeof WebSocket = WebSocket, url = PUBLIC_WS) {
    this.rpc = new Rpc(async () => new URL(url), Socket)
  }
  async symbols() {
    return (await this.rpc.send<{ active_symbols: Instrument[] }>({ active_symbols: 'brief' })).active_symbols
  }
  async chart(symbol: string, period: number, count: number) {
    // Do not promote an unfinished quote if the request crosses a candle boundary.
    const requestedAt = Math.floor(Date.now()/1000)
    const response = await this.rpc.send<{ candles?: RawCandle[] }>({
      ticks_history: symbol, style: 'candles', granularity: granularity(period), end: 'latest', count,
    })
    return candleWindow(response.candles ?? [], period, requestedAt)
  }
  /** One page of history ending at `end` (epoch) or now. The server caps the page size. */
  async history(symbol: string, period: number, o: { end?: number; start?: number; count?: number } = {}) {
    const r = await this.rpc.send<{ candles?: RawCandle[] }>(
      {
        ticks_history: symbol,
        style: 'candles',
        granularity: granularity(period),
        end: o.end ? String(o.end) : 'latest',
        count: o.count ?? 5000,
        ...(o.start ? { start: o.start } : {}),
      },
      30000,
    )
    return closedCandles(r.candles ?? [], period)
  }
  close() {
    this.rpc.close()
  }
}

export class Deriv {
  account: OptionsAccount | null = null
  private rpc: Rpc
  token: Token | null
  /** Called when Deriv rejects an OAuth token, so the caller can forget it. */
  onUnauthorized: () => void = () => undefined

  constructor(
    readonly config: DerivConfig,
    private http: typeof fetch = fetch,
    private Socket: typeof WebSocket = WebSocket,
  ) {
    this.token = config.token ? { value: config.token, kind: 'pat', expires: null } : null
    this.rpc = new Rpc(() => this.otpUrl(), Socket)
  }

  get authenticated() {
    const t = this.token
    return !!t && (t.expires === null || t.expires > Date.now() / 1000 + 60)
  }

  /** Sets (or clears) the OAuth token and drops the connection made with the previous one. */
  setToken(token: Token | null) {
    this.token = token ?? (this.config.token ? { value: this.config.token, kind: 'pat', expires: null } : null)
    this.close()
    this.account = null
  }

  get connected() {
    return this.rpc.connected
  }

  private async rest<T>(path: string, method = 'GET'): Promise<T> {
    if (!this.authenticated) throw new DerivError('Inicia sesión con Deriv para usar la cuenta DEMO')
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token!.value}`,
      Accept: 'application/json',
    }
    // Required for Personal Access Tokens; OAuth bearer tokens do not need it.
    if (this.token!.kind === 'pat') headers['Deriv-App-ID'] = this.config.appId
    let res: Response
    try {
      res = await this.http(REST + path, {
        method,
        headers,
        signal: AbortSignal.timeout(15000),
      })
    } catch {
      throw new DerivError('No se pudo conectar con api.derivws.com')
    }
    if (res.status === 401 || res.status === 403) {
      if (this.token!.kind === 'oauth') {
        this.onUnauthorized()
        throw new DerivError('La sesión de Deriv venció o fue revocada. Vuelve a iniciar sesión.')
      }
      throw new DerivError('Deriv rechazó las credenciales. Revisa DERIV_APP_ID y DERIV_TOKEN (alcance trade).')
    }
    if (!res.ok) throw new DerivError(`Deriv respondió ${res.status} en ${path.split('/').slice(0, 4).join('/')}`)
    return res.json() as Promise<T>
  }

  /** Options accounts of the user (REST). */
  async accounts() {
    return (await this.rest<{ data: OptionsAccount[] }>('/trading/v1/options/accounts')).data
  }

  /** Opens (or reuses) the WebSocket of the demo account. */
  connect() {
    return this.rpc.connect()
  }

  /** Demo account + single-use OTP URL. Asked again on every (re)connection. */
  private async otpUrl() {
    const account = chooseDemo(await this.accounts(), this.config.accountId)
    const { data } = await this.rest<{ data: { url: string } }>(
      `/trading/v1/options/accounts/${encodeURIComponent(account.account_id)}/otp`,
      'POST',
    )
    const url = new URL(data.url)
    // Defence in depth: the OTP URL must point to Deriv's demo socket.
    if (url.protocol !== 'wss:' || !url.hostname.endsWith('derivws.com') || !url.pathname.endsWith('/ws/demo'))
      throw new DerivError('Deriv devolvió una URL de conexión que no es DEMO')
    this.account = account
    return url
  }

  send<T = any>(request: object, timeout = 15000): Promise<T> {
    return this.rpc.send<T>(request, timeout)
  }

  async balance() {
    const r = await this.send<{ balance: { balance: number; currency: string; loginid: string } }>({ balance: 1 })
    return r.balance
  }

  async symbols() {
    return (await this.send<{ active_symbols: Instrument[] }>({ active_symbols: 'brief' })).active_symbols
  }

  async candles(symbol: string, period: number, count = 240): Promise<Candle[]> {
    const r = await this.send<{ candles?: { epoch: number; open: number; high: number; low: number; close: number }[] }>({
      ticks_history: symbol,
      style: 'candles',
      granularity: granularity(period),
      end: 'latest',
      count,
      adjust_start_time: 1,
    })
    return closedCandles(r.candles ?? [], period)
  }

  async durations(symbol: string) {
    const result = await this.send<{ contracts_for: { available: ContractSpec[] } }>({ contracts_for: symbol })
    return allowedMinutes(result.contracts_for.available)
  }

  /** Rise/Fall: asks for a price, then buys at most at that price. */
  async buy(o: { symbol: string; side: 'BUY' | 'SELL'; stake: number; minutes: number }) {
    if (!(o.stake > 0 && o.stake <= this.config.maxStake))
      throw new OrderInputError(`El importe máximo por orden es ${this.config.maxStake} (DERIV_MAX_STAKE)`)
    const minutes = (await this.durations(o.symbol))[o.side]
    if (!minutes.length)
      throw new OrderInputError('Deriv no ofrece este contrato de 1 a 60 minutos para el activo seleccionado.')
    if (!minutes.includes(o.minutes))
      throw new OrderInputError(`Deriv no ofrece ${o.minutes} min para ${o.symbol}. La duración mínima es ${minutes[0]} min. Revisa las opciones disponibles.`)
    const p = await this.send<{ proposal: { id: string; ask_price: number; payout: number; spot: number } }>({
      proposal: 1,
      contract_type: o.side === 'BUY' ? 'CALL' : 'PUT',
      currency: this.account?.currency ?? 'USD',
      underlying_symbol: o.symbol,
      amount: o.stake,
      basis: 'stake',
      duration: o.minutes,
      duration_unit: 'm',
    })
    const r = await this.send<{ buy: Receipt }>({ buy: p.proposal.id, price: p.proposal.ask_price })
    return { ...r.buy, spot: p.proposal.spot }
  }

  async contract(contractId: number) {
    const r = await this.send<{ proposal_open_contract: OpenContract }>({
      proposal_open_contract: 1,
      contract_id: contractId,
    })
    if (r.proposal_open_contract?.contract_id !== contractId) throw new DerivError('Contrato de Deriv incorrecto')
    return r.proposal_open_contract
  }

  async sell(accountId: string, contractId: number, expiry: number, minimum: number) {
    if (!Number.isSafeInteger(contractId) || contractId <= 0 || !Number.isFinite(minimum) || minimum <= 0)
      throw new OrderInputError('Contrato o precio de cierre no válido.')
    const contract = await this.contract(contractId)
    const bid = resaleBid(contract, expiry)
    if (bid === null) throw new OrderInputError('Deriv ya no permite cerrar este contrato.')
    if (bid < minimum) throw new OrderInputError('La oferta bajó. Revisa el nuevo importe antes de confirmar.')
    if (!this.connected || !this.authenticated || this.account?.account_type !== 'demo' || this.account.account_id !== accountId)
      throw new OrderInputError('La cuenta DEMO cambió. Actualiza los contratos.')
    const { sell } = await this.send<{ sell: { contract_id: number; sold_for: number | string } }>({
      sell: contractId, price: minimum,
    })
    const amount = Number(sell?.sold_for)
    if (sell?.contract_id !== contractId || !Number.isFinite(amount) || amount < minimum)
      throw new DerivError('No se pudo verificar el cierre. Consulta el estado del contrato.')
    return amount
  }

  close() {
    this.rpc.close()
  }
}
