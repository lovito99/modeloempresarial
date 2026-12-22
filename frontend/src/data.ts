import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
export const symbols = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD']
export const periods = [1, 5, 15, 30, 60]
export const models = ['XGBoost', 'LightGBM', 'Random Forest']
export const timeLabel = (n: number) => (n === 60 ? '1h' : n + 'm')
export const money = (n: number, sign = false) =>
  (sign && n > 0 ? '+' : '') + n.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
export const price = (n: number) => n.toFixed(n > 10 ? 3 : 5)
export const clock = (n: number) => new Date(n * 1000).toISOString().slice(11, 19)
export const day = (n: number) =>
  new Date(n * 1000).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', timeZone: 'UTC' })
export type Market = { symbol: string; period: number }
export type Trade = Market & {
  id: number
  started: number
  expiry: number
  side: string
  profit: number | null
  entry: number
  stake: number
  sample: boolean
  source: 'bot' | 'manual' | 'sample'
}
export type Settings = {
  enabled: string[]
  trees: number
  depth: number
  threshold: number
  stake: number
  maxLoss: number
  maxOpen: number
  exposure: number
  dailyTarget?: number
  weeklyLoss?: number
  monthlyBudget?: number
  filters?: { scanner: boolean; rsi: boolean }
}
export type Alert = {
  id: number
  symbol: string
  condition: 'above' | 'below'
  price: number
  created: string
  triggered_at: string | null
  triggered_price: number | null
}
export type State = {
  account: 'local'
  epoch: number
  alerts: Alert[]
  bot: (Market & { last: number }) | null
  stopped: boolean
  settings: Settings
  trades: Trade[]
  events: { at: string; event: string; details: object }[]
  portfolio: {
    balance: number
    open: number
    daily: number
    reserved: number
    weekly: number
    monthly: number
  }
}
export type Candle = {
  time: number
  open: number
  close: number
  high: number
  low: number
  volume: number
}
export type Prediction = { side: string; confidence: number; accuracy: number }
export type Analysis = Prediction & { models: (Prediction & { name: string })[]; candles: Candle[] }
export type Result = { wins: number; trades: number; net: number; drawdown: number; curve: number[] }
export type MeanModel = {
  family: string
  series: 'returns' | 'log_price'
  order: number[]
  aic: number
  bic: number
}
export type Adf = { statistic: number; p_value: number; stationary: boolean }
export type Study = {
  symbol: string
  period: number
  observations: number
  last: number
  stationarity: { log_price: Adf; returns: Adf }
  models: MeanModel[]
  selected: MeanModel
  volatility: { name: string; aic: number; bic: number }[]
  best_volatility: string
  diagnostics: { ljung_box_mean: number; arch_lm: number; ljung_box_garch: number }
  backtest: {
    observations: number
    refit: number
    mae: number
    rmse: number
    directional_accuracy: number
    up_rate: number
    baseline: number
    beats_baseline: boolean
    predictions: { time: number; actual: number; predicted: number }[]
  } | null
  history: { time: number; close: number }[]
  forecast: {
    time: number
    log_return: number
    volatility: number
    price: number
    lower: number
    upper: number
    up_probability: number
  }[]
  horizon_return: number
  direction: 'ALCISTA' | 'BAJISTA' | 'NEUTRAL'
}
export function modelName({ family, order: [p, d, q] }: MeanModel) {
  const args = { AR: [p], MA: [q], ARMA: [p, q], ARIMA: [p, d, q] }[family]
  return args ? `${family}(${args.join(',')})` : 'Media constante'
}
export const direction = (side: string) =>
  side === 'BUY' ? 'Compra' : side === 'SELL' ? 'Venta' : 'Espera'
export const color = (side: string) =>
  side === 'BUY' ? 'positive' : side === 'SELL' ? 'negative' : 'neutral'
export async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(
    '/api/' + path,
    body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {},
  )
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw Error(result?.error ?? 'No se pudo conectar con la terminal')
  return result
}
export function useTerminal() {
  const state = ref<State>(),
    analysis = ref<Analysis>(),
    error = ref(''),
    online = ref(false)
  const symbol = ref(symbols[0]),
    period = ref(5)
  const market = computed(() => ({ symbol: symbol.value, period: period.value }))
  let seq = 0,
    ws: WebSocket,
    timeout: number,
    ended = false
  async function load() {
    const id = ++seq
    try {
      const snapshot = await api<State>('state')
      if (id !== seq) return
      if (snapshot.account !== 'local') {
        state.value = undefined
        analysis.value = undefined
        throw Error('No se pudo verificar el origen de la cuenta local')
      }
      state.value = snapshot
      const data = await api<Analysis>(
        'market?' + new URLSearchParams({ symbol: symbol.value, period: String(period.value) }),
      )
      if (id === seq) {
        analysis.value = data
        error.value = ''
      }
    } catch (e) {
      if (id === seq) error.value = (e as Error).message
    }
  }
  function connect() {
    ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws')
    ws.onopen = () => {
      online.value = true
      if (state.value || error.value) void load()
    }
    ws.onmessage = () => void load()
    ws.onclose = () => {
      online.value = false
      if (!ended) timeout = window.setTimeout(connect, 3000)
    }
  }
  watch(market, () => {
    analysis.value = undefined
    void load()
  })
  onMounted(() => {
    void load()
    connect()
  })
  onUnmounted(() => {
    ended = true
    clearTimeout(timeout)
    ws?.close()
  })
  return { state, analysis, error, online, symbol, period, market, load }
}

export type ScanRow = Market & {
  time: number
  price: number
  change: number
  score: number
  label: string
  rsi: number
  adx: number
  atr: number
  flags: string[]
}
export const sources = { bot: 'Bot', manual: 'Manual', sample: 'Ejemplo' } as const
export const usd = (n: number) =>
  n >= 1e6 ? '$' + (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? '$' + Math.round(n / 1e3) + 'K' : '$' + n
export const ago = (seconds: number) => {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - seconds))
  return s < 3600 ? Math.max(1, Math.round(s / 60)) + ' min' : s < 86400 ? Math.round(s / 3600) + ' h' : Math.round(s / 86400) + ' d'
}
/** Same rules as risk-engine/index.ts, for advice in the browser. The backend decides. */
export function riskBlock(s: Settings, p: State['portfolio'], stopped: boolean, stake = s.stake) {
  if (stopped) return 'Parada de emergencia activa'
  if (p.open >= s.maxOpen) return 'Límite de operaciones simultáneas'
  if (p.daily - p.reserved - stake < -s.maxLoss) return 'Límite de pérdida diaria'
  if (p.reserved + stake > (p.balance * s.exposure) / 100) return 'Límite de exposición'
  if (s.dailyTarget && p.daily >= s.dailyTarget) return 'Objetivo diario alcanzado'
  if (s.weeklyLoss && p.weekly - p.reserved - stake < -s.weeklyLoss) return 'Límite de pérdida semanal'
  if (s.monthlyBudget && p.monthly - p.reserved - stake < -s.monthlyBudget)
    return 'Presupuesto mensual agotado'
  return null
}
export const countdown = (s: number) =>
  `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`
