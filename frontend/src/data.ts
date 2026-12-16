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
}
export type State = {
  account: 'local'
  bot: (Market & { last: number }) | null
  stopped: boolean
  settings: Settings
  trades: Trade[]
  events: { at: string; event: string; details: object }[]
  portfolio: { balance: number; open: number; daily: number; reserved: number }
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
