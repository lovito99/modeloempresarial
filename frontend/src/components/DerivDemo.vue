<script setup lang="ts">
import { dateTime, timeZone, zoneLabel } from '../time'
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { PlugZap, ArrowUpRight, ArrowDownRight, RefreshCw, LogIn, LogOut, UserPlus } from 'lucide-vue-next'
import Signal from './Signal.vue'
import DerivChart from './DerivChart.vue'
import { type Analysis, type Market, api, money, timeLabel, direction, clock } from '../data'
import DerivSimulation from './DerivSimulation.vue'
import './skills/skills.css'

const emit = defineEmits<{ open: [Market]; info: []; go: [string] }>()
const props = withDefaults(
  defineProps<{
    symbolsAvailable?: string[]
    market: Market
    analysis?: Analysis
    analysisNotice?: string
    stopped?: boolean
    online?: boolean
    notice?: { ok: boolean; text: string }
  }>(),
  { stopped: true, online: false },
)
type Status = {
  configured: boolean
  authenticated: boolean
  method?: 'oauth' | 'pat' | null
  expires?: number | null
  signIn?: boolean
  connected: boolean
  maxStake?: number
  pnl?: number
  account: { id: string; type: string; currency: string; group: string } | null
  balance: { balance: number; currency: string; loginid: string } | null
}
type Symbol = { symbol: string; name: string; market: string; open: boolean; pip: number }
type Candle = { time: number; open: number; high: number; low: number; close: number }
type Contract = {
  id: number
  contract_id: number
  symbol: string
  side: 'BUY' | 'SELL'
  stake: number
  buy_price: number
  payout: number
  entry: number | null
  started: number
  expiry: number
  status: string
  profit: number | null
}

const status = ref<Status>(),
  symbols = ref<Symbol[]>([]),
  last = ref<Candle>(),
  quote = ref<Candle | null>(null),
  contracts = ref<Contract[]>([])
const form = ref({ symbol: '', period: props.market.period, stake: 1, minutes: 5 })
type Side = 'BUY' | 'SELL'
const side = ref<Side | ''>('')
const durations = ref<Record<Side, number[]>>()
const durationError = ref('')
const minutes = computed(() => {
  const choices = durations.value
  return choices ? [...new Set([...choices.BUY, ...choices.SELL])].sort((a, b) => a - b) : []
})
const error = ref(props.notice && !props.notice.ok ? props.notice.text : ''),
  message = ref(props.notice?.ok ? props.notice.text : ''),
  failed = ref(false),
  busy = ref(false)

const selected = computed(() => symbols.value.find((s) => s.symbol === form.value.symbol))
const groups = computed(() => ({
  Divisas: symbols.value.filter((s) => s.market === 'forex'),
  'Índices sintéticos (24/7)': symbols.value.filter((s) => s.market === 'synthetic_index'),
  Otros: symbols.value.filter((s) => !['forex', 'synthetic_index'].includes(s.market)),
}))
const observed: Record<string, string> = { BUY: 'Subida', SELL: 'Bajada', HOLD: 'Neutral' }
const stamp = (value: string) => dateTime(value).slice(5)
const pnl = computed(() => status.value?.pnl ?? 0)
const refreshing = ref(false)
let durationRequest = 0
const stakeValid = computed(
  () =>
    Number.isFinite(form.value.stake) &&
    form.value.stake >= 0.35 &&
    form.value.stake <= (status.value?.maxStake ?? 0) &&
    Math.abs(form.value.stake * 100 - Math.round(form.value.stake * 100)) < 1e-8,
)

function canOrder(direction: Side) {
  return (
    !busy.value &&
    props.online &&
    !props.stopped &&
    status.value?.connected &&
    selected.value?.open &&
    stakeValid.value &&
    durations.value?.[direction].includes(form.value.minutes)
  )
}

async function loadDurations() {
  const id = ++durationRequest
  const symbol = form.value.symbol
  durations.value = undefined
  durationError.value = ''
  side.value = ''
  if (!symbol || !props.online || !status.value?.connected) return
  try {
    const choices = await api<Record<Side, number[]>>('deriv/durations?' + new URLSearchParams({ symbol }))
    if (id !== durationRequest || symbol !== form.value.symbol) return
    durations.value = choices
    if (!minutes.value.length) {
      durationError.value = 'Sin contratos Sube/Baja de hasta 60 minutos para este activo.'
    } else if (!minutes.value.includes(form.value.minutes)) {
      form.value.minutes = minutes.value[0]
    }
  } catch (e) {
    if (id === durationRequest) durationError.value = (e as Error).message
  }
}

async function loadStatus() {
  try {
    const next = await api<Status>('deriv/status')
    if (!props.online) return
    if (next.account?.id !== status.value?.account?.id) {
      symbols.value = []
      contracts.value = []
      form.value.symbol = ''
    }
    status.value = next
    error.value = ''
    if (status.value.authenticated && !symbols.value.length) {
      symbols.value = await api<Symbol[]>('deriv/symbols')
      const previous = props.market.symbol
      form.value.symbol =
        symbols.value.find((s) => s.symbol === previous)?.symbol ??
        symbols.value.find((s) => s.symbol === 'frxEURUSD' && s.open)?.symbol ??
        symbols.value.find((s) => s.open)?.symbol ??
        ''
    }
  } catch (e) {
    if (status.value) status.value.connected = false
    error.value = (e as Error).message
  }
}
async function loadContracts() {
  if (status.value?.connected) contracts.value = await api<Contract[]>('deriv/trades')
}
async function refresh() {
  if (refreshing.value || !props.online) return
  refreshing.value = true
  try {
    await loadStatus()
    await loadContracts()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    refreshing.value = false
  }
}
async function logout() {
  busy.value = true
  try {
    await api('deriv/logout', {})
    symbols.value = []
    message.value = 'Sesión de Deriv cerrada.'
    failed.value = false
    await refresh()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
const expiry = computed(() =>
  status.value?.expires
    ? new Date(status.value.expires * 1000).toLocaleDateString('es-PE', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: timeZone.value,
      })
    : '',
)
async function send() {
  if (!side.value || !canOrder(side.value)) return
  busy.value = true
  message.value = ''
  failed.value = false
  try {
    const r = await api<{ contract_id: number; buy_price: number; payout: number }>('deriv/order', {
      symbol: form.value.symbol,
      side: side.value,
      stake: form.value.stake,
      minutes: form.value.minutes,
      confirm: true,
    })
    message.value = `Contrato ${r.contract_id} comprado por ${money(r.buy_price)}. Pago si acierta: ${money(r.payout)}.`
    side.value = ''
    await refresh()
  } catch (e) {
    side.value = ''
    message.value = (e as Error).message
    failed.value = true
    void loadDurations()
  } finally {
    busy.value = false
  }
}

watch(
  () => [form.value.symbol, form.value.period] as const,
  () => {
    side.value = ''
    if (form.value.symbol || !status.value?.authenticated) {
      emit('open', { symbol: form.value.symbol || props.market.symbol, period: form.value.period })
    }
  },
)
watch([() => form.value.symbol, () => status.value?.connected, () => props.online], () => {
  void loadDurations()
})
watch(
  () => props.online,
  (online) => {
    if (online) {
      void refresh()
    } else {
      if (status.value) status.value.connected = false
    }
  },
)
watch(
  () => props.stopped,
  () => {
    side.value = ''
  },
)
let timer: number
onMounted(() => {
  void refresh()
  timer = window.setInterval(refresh, 10000)
})
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <div class="skill">
    <div class="notice negative" v-if="error && online" role="alert">{{ error }}</div>

    <div :class="status?.authenticated ? 'workspace' : 'public-chart'">
      <DerivChart
        :market="market"
        :pip="selected?.pip"
        :online="online"
        @period="form.period = $event"
        @close="last = $event"
        @quote="quote = $event"
      >
        <select
          v-if="selected"
          class="chart-symbol"
          aria-label="Activo del gráfico"
          v-model="form.symbol"
          :disabled="busy || !!side"
        >
          <optgroup v-for="(list, name) in groups" :key="name" :label="name">
            <option v-for="s in list" :key="s.symbol" :value="s.symbol">{{ s.name }}</option>
          </optgroup>
        </select>
        <select
          v-else
          class="chart-symbol"
          aria-label="Activo de análisis"
          :value="market.symbol"
          @change="emit('open', { ...market, symbol: ($event.target as HTMLSelectElement).value })"
        >
          <option v-for="symbol in symbolsAvailable" :key="symbol">{{ symbol }}</option>
        </select>
      </DerivChart>
      <section class="panel box order" v-if="status?.authenticated">
        <h2>Orden DEMO · Sube/Baja</h2>
        <fieldset class="fields" :disabled="busy || !!side">
          <label
            >Activo<select v-model="form.symbol">
              <optgroup v-for="(list, name) in groups" :key="name" :label="name">
                <option v-for="s in list" :key="s.symbol" :value="s.symbol">
                  {{ s.name }}{{ s.open ? '' : ' (cerrado)' }}
                </option>
              </optgroup>
            </select></label
          >
          <label
            >Importe (USD)<input
              type="number"
              min="0.35"
              :max="status.maxStake"
              step="0.01"
              v-model.number="form.stake"
          /></label>
          <label
            >Duración (min)
            <select v-model.number="form.minutes" :disabled="!minutes.length">
              <option v-for="m in minutes" :key="m" :value="m">{{ m }} min</option>
            </select>
          </label>
        </fieldset>
        <div class="actions" v-if="durationError" role="alert">
          <span class="negative">{{ durationError }}</span>
          <button class="link" :disabled="!status.connected" @click="loadDurations">Reintentar</button>
        </div>
        <div v-else-if="!durations && status.connected" role="status">Consultando duraciones en Deriv…</div>
        <div v-else-if="minutes.length" class="hint">
          Duración mínima de {{ selected?.name }} en Angelo · {{ minutes[0] }} min
        </div>
        <div v-if="!stakeValid" class="negative" role="alert">
          Ingresa de $0.35 a {{ money(status.maxStake ?? 0) }} con hasta dos decimales.
        </div>
        <div class="metric">
          Saldo virtual<b>{{ status.balance ? money(status.balance.balance) : '…' }}</b>
        </div>
        <div class="metric">
          Último cierre · {{ timeLabel(form.period) }}<b>{{ last ? last.close : '…' }}</b>
        </div>
        <div class="metric">
          Precio en formación<b>{{ quote?.close ?? '—' }}</b>
        </div>
        <div class="metric">
          Próximo cierre · {{ zoneLabel
          }}<b>{{ quote ? dateTime(quote.time + form.period * 60).slice(5, 16) : '—' }}</b>
        </div>
        <div class="actions" v-if="!side">
          <span v-if="!selected?.open" class="hint">Mercado cerrado. Puedes simular con el historial.</span>
          <button class="primary buy" :disabled="!canOrder('BUY')" @click="side = 'BUY'">
            <ArrowUpRight :size="17" />Sube
          </button>
          <button class="primary sell" :disabled="!canOrder('SELL')" @click="side = 'SELL'">
            <ArrowDownRight :size="17" />Baja
          </button>
        </div>
        <div class="actions" v-else>
          <button class="primary" :disabled="!canOrder(side)" @click="send">
            Confirmar {{ side === 'BUY' ? 'Sube' : 'Baja' }} · {{ selected?.name }} · {{ money(form.stake) }} ·
            {{ form.minutes }} min en DEMO
          </button>
          <button class="secondary" :disabled="busy" @click="side = ''">Cancelar</button>
        </div>
        <div v-if="message" :class="failed ? 'negative' : 'positive'" role="status">{{ message }}</div>
        <p class="hint">
          La duración del contrato es independiente de la vela. Deriv fija el precio al confirmar la compra con
          dinero virtual.
        </p>
      </section>
    </div>
    <section class="panel box" v-if="status && !status.configured">
      <h2><PlugZap :size="20" class="blue-text" />Deriv DEMO · sin configurar</h2>
      <p>Para conectar el backend con tu cuenta DEMO de Deriv:</p>
      <ol>
        <li>
          En el portal de desarrolladores de Deriv registra una aplicación OAuth con el alcance <b>trade</b> y
          copia su <b>App ID</b>.
        </li>
        <li>
          Registra como URL de retorno exactamente <code>http://localhost:8088/api/deriv/callback</code> (o
          <code>http://localhost:5173/api/deriv/callback</code> en desarrollo).
        </li>
        <li>
          Copia <code>backend/.env.example</code> como <code>backend/.env</code> y completa
          <code>DERIV_APP_ID</code> y <code>DERIV_REDIRECT_URI</code> con esa misma URL.
        </li>
        <li>Reinicia el backend: <code>docker compose up -d --build backend</code>.</li>
        <li>Vuelve aquí y pulsa <b>Iniciar sesión con Deriv</b>.</li>
      </ol>
      <p class="hint">El token solo se guarda en el backend. Angelo rechaza cuentas reales de Deriv.</p>
    </section>

    <section class="panel box" v-else-if="status && !status.authenticated">
      <h2><PlugZap :size="20" class="blue-text" />Conecta tu cuenta DEMO de Deriv</h2>
      <p>
        Inicia sesión en Deriv y autoriza a Angelo a operar (alcance <b>trade</b>). Deriv te devolverá a esta
        pantalla. Si aún no tienes cuenta, créala: recibirás una cuenta DEMO con USD 10,000 virtuales.
      </p>
      <div class="actions" v-if="status.signIn">
        <a class="primary button" href="/api/deriv/login"><LogIn :size="17" />Iniciar sesión con Deriv</a>
        <a class="secondary button" href="/api/deriv/login?signup=1"
          ><UserPlus :size="17" />Crear cuenta en Deriv</a
        >
      </div>
      <p v-else class="negative">
        Falta <code>DERIV_REDIRECT_URI</code> en <code>backend/.env</code>. Debe coincidir exactamente con la
        URL de retorno registrada en tu aplicación de Deriv.
      </p>
      <p class="hint">
        La sesión dura lo que indique Deriv (hoy, unos 30 días) y no se renueva sola: al vencer, vuelve a
        iniciar sesión.
      </p>
    </section>

    <div class="workspace">
      <div :class="status?.authenticated ? 'two' : 'public-chart'">
        <section class="panel box" v-if="status?.authenticated">
          <div class="section-head">
            <h2><PlugZap :size="20" class="blue-text" />Cuenta Deriv</h2>
            <span class="badge" :class="status.connected ? 'positive' : 'negative'">{{
              status.connected ? 'Conectado' : 'Sin conexión'
            }}</span>
          </div>
          <div class="metric">
            Cuenta<b>{{ status.account?.id }} · {{ status.account?.type.toUpperCase() }}</b>
          </div>
          <div class="metric">
            Saldo virtual<b>{{
              status.balance ? money(status.balance.balance) + ' ' + status.balance.currency : '…'
            }}</b>
          </div>
          <div class="metric">
            Resultado de contratos cerrados<b :class="pnl >= 0 ? 'positive' : 'negative'">{{
              money(pnl, true)
            }}</b>
          </div>
          <div class="metric">
            Importe máximo por orden<b>{{ money(status.maxStake ?? 0) }}</b>
          </div>
          <div class="metric">
            Acceso<b>{{
              status.method === 'oauth' ? 'OAuth' + (expiry ? ' · vence ' + expiry : '') : 'Token personal'
            }}</b>
          </div>
          <div class="actions">
            <button class="secondary" :disabled="!online || refreshing || busy" @click="refresh">
              <RefreshCw :size="16" />Actualizar
            </button>
            <button v-if="status.method === 'oauth'" class="secondary" :disabled="busy" @click="logout">
              <LogOut :size="16" />Cerrar sesión
            </button>
          </div>
        </section>

        <section class="panel box">
          <div v-if="analysis?.live" class="learning">
            <div class="section-head">
              <h2>Aprendizaje · {{ timeLabel(market.period) }}</h2>
              <button class="link" @click="emit('go', 'Modelos IA')">Ver modelos</button>
            </div>
            <p v-if="analysis.stale" class="negative">Última señal histórica. Falta un cierre reciente.</p>
            <div class="metric">
              Validación en {{ analysis.validation }} muestras<b
                >{{ analysis.accuracy }}% · Referencia {{ analysis.baseline }}%</b
              >
            </div>
            <div class="metric">
              Aciertos en vivo, incluida la espera<b>{{ analysis.live.correct }} / {{ analysis.live.total }}</b>
            </div>
            <div class="metric">
              Aciertos de compra o venta<b>{{ analysis.live.hits }} / {{ analysis.live.directional }}</b>
            </div>
            <p class="hint">
              Entrenamiento #{{ analysis.runId }} · {{ analysis.samples }} ejemplos etiquetados de Deriv. La
              señal estima la próxima vela. La duración del contrato puede ser distinta.
            </p>
          </div>
          <p v-else role="status">{{ analysisNotice || 'Preparando el análisis de Deriv…' }}</p>
        </section>
      </div>
      <Signal v-if="!analysisNotice" :data="analysis" @info="emit('info')" />
      <section v-else class="panel box">
        <h2>Señal de IA</h2>
        <p>Selecciona un intervalo con más historial.</p>
      </section>
    </div>

    <details class="panel box" v-if="analysis?.history?.length">
      <summary>Historial de señales · {{ market.symbol }} · {{ timeLabel(market.period) }}</summary>
      <p class="hint">
        Se conserva la primera señal de cada vela. Se compara con el cierre siguiente usando la misma banda
        neutral que en el entrenamiento. Una espera también puede deberse al umbral de confianza. Los aciertos
        no representan ganancias.
      </p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Ajuste</th>
              <th>Emisión {{ zoneLabel }}</th>
              <th>Señal</th>
              <th>Confianza</th>
              <th>Cierre {{ zoneLabel }}</th>
              <th>Observado</th>
              <th>Evaluación</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in analysis.history" :key="row.run_id">
              <td>#{{ row.run_id }}</td>
              <td>{{ stamp(row.issued_at) }}</td>
              <td>{{ direction(row.side) }}</td>
              <td>{{ row.confidence }}%</td>
              <td>{{ stamp(row.target) }}</td>
              <td>{{ row.actual ? observed[row.actual] : '—' }}</td>
              <td>{{ row.actual ? (row.actual === row.side ? 'Acierto' : 'Fallo') : 'Sin cierre' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
    <template v-if="status?.authenticated">
      <DerivSimulation
        v-if="selected"
        :key="[status.account?.id, form.symbol, form.period].join('-')"
        :symbol="form.symbol"
        :name="selected.name"
        :period="form.period"
      />

      <section class="panel box">
        <h2>Contratos DEMO</h2>
        <div v-if="!contracts.length" class="state">Todavía no hay contratos.</div>
        <div class="table-wrap" v-else>
          <table>
            <thead>
              <tr>
                <th>Contrato</th>
                <th>Orden</th>
                <th class="num">Importe</th>
                <th class="num">Pago</th>
                <th>Vence ({{ zoneLabel }})</th>
                <th class="num">Resultado</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in contracts" :key="c.id">
                <td>{{ c.contract_id }}</td>
                <td>{{ direction(c.side) }} {{ c.symbol }}</td>
                <td class="num">{{ money(Number(c.buy_price)) }}</td>
                <td class="num">{{ money(Number(c.payout)) }}</td>
                <td>{{ clock(c.expiry) }}</td>
                <td
                  class="num"
                  :class="c.profit === null ? '' : Number(c.profit) > 0 ? 'positive' : 'negative'"
                >
                  {{ c.profit === null ? 'Abierto' : money(Number(c.profit), true) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
    <div v-else-if="!status && online && !error" class="loading panel" role="status">Conectando con Deriv…</div>
  </div>
</template>
<style scoped>
summary {
  cursor: pointer;
  font-weight: 600;
}
.chart-symbol {
  font-weight: 660;
  max-width: 195px;
  font-size: 16px;
  padding: 5px 8px;
  height: 35px;
}
.workspace,
.public-chart {
  min-width: 0;
}
.order .buy,
.order .sell {
  flex: 1;
  height: 46px;
}
.skill .two {
  align-items: stretch;
}
.skill .actions {
  margin-top: 16px;
}
.skill .metric b {
  text-align: right;
  overflow-wrap: anywhere;
}
.skill .section-head {
  flex-wrap: wrap;
  gap: 10px;
}
.skill .order .fields {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.order .fields label:first-child {
  grid-column: 1 / -1;
}
@media (max-width: 1100px) {
  .skill .workspace .two {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 580px) {
  .chart-symbol {
    max-width: 145px;
    font-size: 14px;
  }
}
.buy {
  background: #087a53;
}
.sell {
  background: #c93348;
}
.button {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  text-decoration: none;
}
ol {
  padding-left: 1.2rem;
  line-height: 1.7;
}
</style>
