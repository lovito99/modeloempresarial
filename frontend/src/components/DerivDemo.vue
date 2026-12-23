<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { PlugZap, ArrowUpRight, ArrowDownRight, RefreshCw, LogIn, LogOut, UserPlus } from 'lucide-vue-next'
import { api, money, timeLabel, periods, direction, clock } from '../data'
import './skills/skills.css'

const props = defineProps<{ notice?: { ok: boolean; text: string } }>()
type Status = {
  configured: boolean
  authenticated: boolean
  method?: 'oauth' | 'pat' | null
  expires?: number | null
  signIn?: boolean
  connected: boolean
  maxStake?: number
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
  candles = ref<Candle[]>([]),
  contracts = ref<Contract[]>([])
const form = ref({ symbol: '', period: 1, stake: 1, minutes: 5 })
const side = ref<'BUY' | 'SELL' | ''>('')
const error = ref(props.notice && !props.notice.ok ? props.notice.text : ''),
  message = ref(props.notice?.ok ? props.notice.text : ''),
  failed = ref(false),
  busy = ref(false)

const selected = computed(() => symbols.value.find((s) => s.symbol === form.value.symbol))
const last = computed(() => candles.value.at(-1))
const groups = computed(() => ({
  Divisas: symbols.value.filter((s) => s.market === 'forex'),
  'Índices sintéticos (24/7)': symbols.value.filter((s) => s.market === 'synthetic_index'),
}))
const line = computed(() => {
  const y = candles.value.map((c) => c.close)
  if (y.length < 2) return ''
  const max = Math.max(...y),
    range = max - Math.min(...y) || 1
  return y.map((v, i) => `${(i * 600) / (y.length - 1)},${((max - v) * 150) / range}`).join(' ')
})
const pnl = computed(() => contracts.value.reduce((s, c) => s + (c.profit === null ? 0 : Number(c.profit)), 0))

async function loadStatus() {
  try {
    status.value = await api<Status>('deriv/status')
    error.value = ''
    if (status.value.authenticated && !symbols.value.length) {
      symbols.value = await api<Symbol[]>('deriv/symbols')
      form.value.symbol =
        symbols.value.find((s) => s.symbol === 'frxEURUSD' && s.open)?.symbol ??
        symbols.value.find((s) => s.open)?.symbol ??
        ''
    }
  } catch (e) {
    error.value = (e as Error).message
  }
}
async function loadCandles() {
  if (!form.value.symbol || !status.value?.authenticated) return
  try {
    candles.value = await api<Candle[]>(
      'deriv/candles?' + new URLSearchParams({ symbol: form.value.symbol, period: String(form.value.period) }),
    )
  } catch (e) {
    candles.value = []
    error.value = (e as Error).message
  }
}
async function loadContracts() {
  if (status.value?.configured) contracts.value = await api<Contract[]>('deriv/trades').catch(() => contracts.value)
}
async function refresh() {
  await loadStatus()
  await Promise.all([loadCandles(), loadContracts()])
}
async function logout() {
  busy.value = true
  try {
    await api('deriv/logout', {})
    symbols.value = []
    candles.value = []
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
    ? new Date(status.value.expires * 1000).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' })
    : '',
)
async function send() {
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
    message.value = (e as Error).message
    failed.value = true
  } finally {
    busy.value = false
  }
}

watch(() => [form.value.symbol, form.value.period], loadCandles)
let timer: number
onMounted(() => {
  void refresh()
  timer = window.setInterval(refresh, 10000)
})
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <div class="stack">
    <div class="notice negative" v-if="error" role="alert">{{ error }}</div>

    <section class="panel box" v-if="status && !status.configured">
      <h2><PlugZap :size="20" class="blue-text" />Deriv DEMO · sin configurar</h2>
      <p>Para conectar el backend con tu cuenta DEMO de Deriv:</p>
      <ol>
        <li>En el portal de desarrolladores de Deriv registra una aplicación OAuth con el alcance <b>trade</b> y copia su <b>App ID</b>.</li>
        <li>Registra como URL de retorno exactamente <code>http://localhost:8088/api/deriv/callback</code> (o <code>http://localhost:5173/api/deriv/callback</code> en desarrollo).</li>
        <li>Copia <code>backend/.env.example</code> como <code>backend/.env</code> y completa <code>DERIV_APP_ID</code> y <code>DERIV_REDIRECT_URI</code> con esa misma URL.</li>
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
        <a class="secondary button" href="/api/deriv/login?signup=1"><UserPlus :size="17" />Crear cuenta en Deriv</a>
      </div>
      <p v-else class="negative">
        Falta <code>DERIV_REDIRECT_URI</code> en <code>backend/.env</code>. Debe coincidir exactamente con la URL de retorno
        registrada en tu aplicación de Deriv.
      </p>
      <p class="hint">La sesión dura lo que indique Deriv (hoy, unos 30 días) y no se renueva sola: al vencer, vuelve a iniciar sesión.</p>
    </section>

    <template v-else-if="status">
      <div class="two">
        <section class="panel box">
          <div class="section-head">
            <h2><PlugZap :size="20" class="blue-text" />Cuenta Deriv</h2>
            <span class="badge" :class="status.connected ? 'positive' : 'negative'">{{
              status.connected ? 'Conectado' : 'Sin conexión'
            }}</span>
          </div>
          <div class="metric">Cuenta<b>{{ status.account?.id }} · {{ status.account?.type.toUpperCase() }}</b></div>
          <div class="metric">
            Saldo virtual<b>{{ status.balance ? money(status.balance.balance) + ' ' + status.balance.currency : '…' }}</b>
          </div>
          <div class="metric">
            Resultado de contratos cerrados<b :class="pnl >= 0 ? 'positive' : 'negative'">{{ money(pnl, true) }}</b>
          </div>
          <div class="metric">Importe máximo por orden<b>{{ money(status.maxStake ?? 0) }}</b></div>
          <div class="metric">
            Acceso<b>{{ status.method === 'oauth' ? 'OAuth' + (expiry ? ' · vence ' + expiry : '') : 'Token personal' }}</b>
          </div>
          <div class="actions">
            <button class="secondary" @click="refresh"><RefreshCw :size="16" />Actualizar</button>
            <button v-if="status.method === 'oauth'" class="secondary" :disabled="busy" @click="logout">
              <LogOut :size="16" />Cerrar sesión
            </button>
          </div>
        </section>

        <section class="panel box">
          <h2>Orden DEMO · Sube/Baja</h2>
          <fieldset class="fields" :disabled="busy">
            <label
              >Activo<select v-model="form.symbol">
                <optgroup v-for="(list, name) in groups" :key="name" :label="name">
                  <option v-for="s in list" :key="s.symbol" :value="s.symbol" :disabled="!s.open">
                    {{ s.name }}{{ s.open ? '' : ' (cerrado)' }}
                  </option>
                </optgroup>
              </select></label
            >
            <label
              >Importe (USD)<input type="number" min="0.35" :max="status.maxStake" step="0.01" v-model.number="form.stake"
            /></label>
            <label>Duración (min)<input type="number" min="1" max="60" step="1" v-model.number="form.minutes" /></label>
          </fieldset>
          <div class="metric">Último precio<b>{{ last ? last.close : '…' }}</b></div>
          <div class="actions" v-if="!side">
            <button class="primary buy" :disabled="busy || !selected?.open" @click="side = 'BUY'">
              <ArrowUpRight :size="17" />Sube
            </button>
            <button class="primary sell" :disabled="busy || !selected?.open" @click="side = 'SELL'">
              <ArrowDownRight :size="17" />Baja
            </button>
          </div>
          <div class="actions" v-else>
            <button class="primary" :disabled="busy" @click="send">
              Confirmar {{ side === 'BUY' ? 'Sube' : 'Baja' }} de {{ money(form.stake) }} en DEMO
            </button>
            <button class="secondary" :disabled="busy" @click="side = ''">Cancelar</button>
          </div>
          <p v-if="message" :class="failed ? 'negative' : 'positive'" role="status">{{ message }}</p>
          <p class="hint">Se envía a Deriv con dinero virtual. El precio final lo fija Deriv al comprar.</p>
        </section>
      </div>

      <section class="panel box">
        <div class="section-head">
          <h2>Precio real · {{ selected?.name ?? form.symbol }}</h2>
          <select v-model="form.period" aria-label="Intervalo">
            <option v-for="p in periods" :key="p" :value="p">{{ timeLabel(p) }}</option>
          </select>
        </div>
        <svg v-if="line" viewBox="0 0 600 150" preserveAspectRatio="none" class="spark" role="img" aria-label="Cierres recientes">
          <polyline :points="line" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
        <p v-else class="state">Sin velas para este activo.</p>
        <p class="hint" v-if="last">{{ candles.length }} velas de Deriv · última {{ clock(last.time) }} UTC</p>
      </section>

      <section class="panel box">
        <h2>Contratos DEMO</h2>
        <div v-if="!contracts.length" class="state">Todavía no hay contratos.</div>
        <div class="table-wrap" v-else>
          <table>
            <thead>
              <tr>
                <th>Contrato</th><th>Orden</th><th class="num">Importe</th><th class="num">Pago</th><th>Vence (UTC)</th><th class="num">Resultado</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in contracts" :key="c.id">
                <td>{{ c.contract_id }}</td>
                <td>{{ direction(c.side) }} {{ c.symbol }}</td>
                <td class="num">{{ money(Number(c.buy_price)) }}</td>
                <td class="num">{{ money(Number(c.payout)) }}</td>
                <td>{{ clock(c.expiry) }}</td>
                <td class="num" :class="c.profit === null ? '' : Number(c.profit) > 0 ? 'positive' : 'negative'">
                  {{ c.profit === null ? 'Abierto' : money(Number(c.profit), true) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
    <div v-else class="loading panel" role="status">Conectando con Deriv…</div>
  </div>
</template>
<style scoped>
.buy {
  background: #16a34a;
}
.sell {
  background: #e5484d;
}
.spark {
  width: 100%;
  height: 170px;
  color: var(--blue, #2563eb);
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
