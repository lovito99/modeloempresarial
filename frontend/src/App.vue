<script setup lang="ts">
import { dateTime, zoneLabel, timeZone } from './time'
import { ref, onMounted, onUnmounted, computed, watch } from 'vue'
import {
  LayoutDashboard,
  BrainCircuit,
  ChartSpline,
  ArrowLeftRight,
  ShieldCheck,
  Bell,
  ChevronDown,
  Wallet,
  Play,
  Square,
  Power,
  Clock3,
  Check,
  LogIn,
  ArrowUpRight,
  UserRound,
  X,
  Menu,
  Sigma,
  Sparkles,
  PlugZap,
  Database,
} from 'lucide-vue-next'
import { api, useTerminal, timeLabel, money, clock } from './data'
import IQOptionLogin from './components/IQOptionLogin.vue'
import MarketChart from './components/MarketChart.vue'
import Stats from './components/Stats.vue'
import Signal from './components/Signal.vue'
import Trades from './components/Trades.vue'
import Controls from './components/Controls.vue'
import Econometrics from './components/Econometrics.vue'
import Skills from './components/Skills.vue'
import SkillsSummary from './components/SkillsSummary.vue'
import DerivDemo from './components/DerivDemo.vue'
import RealData from './components/RealData.vue'
import type { Market } from './data'
const pages = ['Terminal', 'Skills', 'Modelos IA', 'Econometría', 'Backtesting', 'Operaciones', 'Riesgo', 'Datos reales']
const icons = [LayoutDashboard, Sparkles, BrainCircuit, Sigma, ChartSpline, ArrowLeftRight, ShieldCheck, Database]
const page = ref(pages[0]),
  menu = ref(''),
  modal = ref(''),
  dialog = ref<HTMLDialogElement>()
const message = ref(''),
  busy = ref(false),
  time = ref(Date.now() / 1000)
const isDeriv = ref(location.hash !== '#local')
const { state, analysis, analysisNotice, error, online, symbol, period, market, load } = useTerminal(isDeriv)
const isHome = computed(() => page.value === pages[0])
// Return from the Deriv sign-in: /?deriv=ok or /?deriv=error&message=...
const derivNotice = ref<{ ok: boolean; text: string }>()
{
  const q = new URLSearchParams(location.search)
  if (q.has('deriv')) {
    const ok = q.get('deriv') === 'ok'
    derivNotice.value = { ok, text: ok ? 'Sesión de Deriv iniciada.' : (q.get('message') ?? 'No se pudo iniciar sesión.').slice(0, 300) }
    page.value = 'Terminal'
    history.replaceState(null, '', location.pathname + '#deriv')
  }
}
const seen = ref(localStorage.getItem('lastSeen') ?? '')
const updated = computed(() => state.value?.events[0]?.at ?? '')
let timer: number
function toggle(name: string) {
  menu.value = menu.value === name ? '' : name
}
function switchAccount(deriv: boolean) {
  if (isDeriv.value === deriv) return go('Terminal')
  history.replaceState(null, '', location.pathname + (deriv ? '#deriv' : '#local'))
  location.reload()
}
function go(name: string) {
  page.value = name
  menu.value = ''
  window.scrollTo(0, 0)
}
function open(name: string) {
  menu.value = ''
  modal.value = name
  if (name === 'Actividad') {
    seen.value = updated.value
    localStorage.setItem('lastSeen', updated.value)
  }
  dialog.value?.showModal()
}
async function bot(action: string) {
  busy.value = true
  message.value = ''
  try {
    await api('bot', action === 'start' ? { action, account: 'local', market: market.value } : { action })
    await load()
  } catch (e) {
    message.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
function openSkill(i: number) {
  localStorage.setItem('skill', String(i))
  go('Skills')
}
function openMarket(m: Market) {
  symbol.value = m.symbol
  period.value = m.period
  if (!isHome.value) go('Terminal')
}
// Price Alerts: browser notification for alerts fired while the page is open.
const notified = new Set<number>()
watch(
  () => state.value?.alerts,
  (alerts, before) => {
    for (const a of alerts ?? []) {
      if (!a.triggered_at || notified.has(a.id)) continue
      notified.add(a.id)
      if (before && typeof Notification !== 'undefined' && Notification.permission === 'granted')
        new Notification('Alerta de precio · ' + a.symbol, {
          body: `${a.condition === 'above' ? 'Subió a' : 'Bajó a'} ${a.triggered_price}`,
        })
    }
  },
)
function closeMenus() {
  menu.value = ''
}
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape') closeMenus()
}
onMounted(() => {
  timer = window.setInterval(() => (time.value = Date.now() / 1000), 1000)
  document.addEventListener('click', closeMenus)
  document.addEventListener('keydown', escape)
})
onUnmounted(() => {
  clearInterval(timer)
  document.removeEventListener('click', closeMenus)
  document.removeEventListener('keydown', escape)
})
</script>
<template>
  <header>
    <div class="wrap top">
      <button class="icon hamburger" aria-label="Navegación" @click.stop="toggle('nav')">
        <Menu :size="22" />
      </button>
      <button class="brand" @click="go('Terminal')"><img src="/mark.svg" alt="" />Angelo</button>
      <nav :class="{ visible: menu === 'nav' }">
        <button
          v-for="(p, i) in pages"
          :key="p"
          :aria-current="page === p ? 'page' : undefined"
          @click="go(p)"
        >
          <component :is="icons[i]" :size="18" />{{ isDeriv && p === 'Terminal' ? 'Deriv DEMO' : p }}
        </button>
      </nav>
      <div class="top-right">
        <span v-if="state" class="terminal-clock" :title="timeZone"><Clock3 :size="15" />{{ clock(time) }} <span>{{ zoneLabel }}</span></span>
        <button class="icon bell" aria-label="Actividad" @click="open('Actividad')">
          <Bell :size="20" /><i v-if="updated !== seen" />
        </button>
        <span class="divider" />
        <div class="dropdown">
          <button
            class="user"
            aria-label="Menú de cuenta"
            :aria-expanded="menu === 'user'"
            @click.stop="toggle('user')"
          >
            <span><UserRound :size="18" /></span><ChevronDown :size="15" />
          </button>
          <div v-if="menu === 'user'" class="popover">
            <section v-if="!isDeriv" class="broker-profile" aria-label="Cuenta de IQ Option">
              <div class="section-head">
                <strong>IQ Option</strong>
                <span class="badge neutral">Sin vincular</span>
              </div>
              <p>Angelo no puede comprobar tu sesión. Si ves tu perfil en IQ Option, ya iniciaste sesión.</p>
              <a class="link" href="https://iqoption.com/es/profile" target="_blank" rel="noopener noreferrer">
                Ver mi perfil en IQ Option <ArrowUpRight :size="16" />
              </a>
              <IQOptionLogin compact />
            </section>
            <b>{{ isDeriv ? 'Deriv DEMO' : 'Simulador local' }}</b>
            <button v-if="!isDeriv" @click="open('Saldo local')">Saldo local</button>
            <button @click="go('Riesgo')">Gestionar riesgo</button>
          </div>
        </div>
      </div>
    </div>
  </header>
  <main class="wrap">
    <div class="page-head">
      <div class="title">
        <h1>{{ isHome ? (isDeriv ? 'Deriv DEMO' : 'Terminal de trading') : page }}</h1>
        <span v-if="isDeriv" class="status" :class="online ? 'blue-text' : 'neutral'">
          {{ online ? (state?.connected ? 'API Deriv · Saldo virtual' : 'Análisis de Deriv') : 'Reconectando con Angelo…' }}
        </span>
        <span v-else class="status" :class="online && !error ? 'positive' : 'negative'"
          ><i />{{ online && !error ? 'Datos simulados' : 'Sin conexión' }}</span
        >
      </div>
      <div class="controls">
        <div class="dropdown">
          <button class="secondary" @click.stop="toggle('account')" :aria-expanded="menu === 'account'">
            <Wallet :size="17" class="blue-text" />{{ isDeriv ? 'Deriv DEMO' : 'Simulador local' }}<ChevronDown :size="15" />
          </button>
          <div class="popover account" v-if="menu === 'account'">
            <button @click="switchAccount(false)"><Check v-if="!isDeriv" :size="16" />Simulador local</button>
            <button @click="switchAccount(true)"><PlugZap :size="16" />DEMO de Deriv (API)</button>
            <a href="/iqoption"><ArrowUpRight :size="16" />DEMO de IQ Option</a>
            <button @click="open('Cuenta REAL')"><LogIn :size="16" />Cuenta REAL</button>
          </div>
        </div>
        <button
          v-if="!state?.stopped && (!isDeriv || state?.bot)"
          class="primary"
          :class="{ running: state?.bot }"
          :disabled="busy || !state || (!state.bot && (!online || !analysis || !!error))"
          @click="state?.bot ? bot('stop') : open('Iniciar bot')"
        >
          <component :is="state?.bot ? Square : Play" :size="15" fill="currentColor" />{{
            state?.bot ? (isDeriv ? 'Detener bot local' : 'Detener bot') : 'Iniciar bot'
          }}
        </button>
        <button class="secondary" v-else-if="state?.stopped" @click="bot('unlock')">Desbloquear</button>
        <button
          class="secondary kill"
          title="Parada de emergencia"
          aria-label="Parada de emergencia"
          :disabled="state?.stopped"
          @click="bot('kill')"
        >
          <Power :size="18" />
        </button>
      </div>
    </div>
    <div class="notice negative" v-if="error || message" role="alert">
      {{ error || message
      }}<button
        class="link"
        @click="
          message = '';
          load()
        "
      >
        Reintentar
      </button>
    </div>
    <div class="notice negative" v-if="state?.stopped">
      Parada de emergencia activa. Las operaciones abiertas se liquidarán al vencimiento.
    </div>
    <div class="notice positive" v-else-if="state?.bot">
      Bot local activo · {{ state.bot.symbol }} · {{ timeLabel(state.bot.period) }} ·
      {{ money(state.settings.stake) }} por operación · Próxima evaluación
      {{ clock(state.bot.last + state.bot.period * 60) }} {{ zoneLabel }}
    </div>
    <div class="notice" v-if="analysisNotice && !isHome">{{ analysisNotice }}</div>
    <template v-if="state">
      <div class="stack" v-if="isHome && !isDeriv">
        <Stats :state="state" />
        <div class="workspace">
          <MarketChart :data="analysis" v-model:symbol="symbol" v-model:period="period" />
          <Signal :data="analysis" :threshold="state.settings.threshold" @info="open('Señal de IA')" />
        </div>
        <SkillsSummary
          :state="state"
          :market="market"
          :analysis="analysis"
          :time="Math.floor(time)"
          @open="openMarket"
          @skill="openSkill"
          @go="go"
        />
        <Trades :state="state" :trades="state.trades" @more="go('Operaciones')" />
      </div>
      <Trades :state="state" v-else-if="page === 'Operaciones'" :trades="state.trades" all />
      <Econometrics :state="state" v-else-if="page === 'Econometría'" :market="market" />
      <DerivDemo v-else-if="isHome" :threshold="state.settings.threshold" :analysis-notice="analysisNotice" :symbols-available="state.symbols" :market="market" :analysis="analysis" @open="openMarket"
        @info="open('Señal de IA')" @go="go" :online="online" :stopped="state.stopped || !!error" :notice="derivNotice" />
      <RealData :market="isDeriv ? market : undefined" v-else-if="page === 'Datos reales'" />
      <Skills
        v-else-if="page === 'Skills'"
        :state="state"
        :market="market"
        :analysis="analysis"
        :time="Math.floor(time)"
        @reload="load"
        @open="openMarket"
        @go="go"
      />
      <Controls
        v-else
        :key="page"
        :page="page"
        :state="state"
        :data="analysis"
        :market="market"
        @reload="load"
        @bot="bot"
      />
    </template>
    <div v-else-if="!error" class="loading panel" role="status">Preparando la terminal…</div>
    <footer v-if="isDeriv">Deriv DEMO · Precios de la API · Contratos con dinero virtual</footer>
    <footer v-else>
      Simulador local · Precios sintéticos e historial inicial de ejemplo · Sin conexión a IQ Option
    </footer>
  </main>
  <dialog ref="dialog" aria-labelledby="dialog-title" @click.self="dialog?.close()">
    <div class="dialog-body">
      <div class="section-head">
        <h2 id="dialog-title">{{ modal }}</h2>
        <button aria-label="Cerrar" class="icon" @click="dialog?.close()"><X :size="19" /></button>
      </div>
      <template v-if="modal === 'Iniciar bot' && state">
        <p>
          El bot usará precios y fondos simulados de Angelo para <b>{{ symbol }} · {{ timeLabel(period) }}</b> con
          {{ money(state.settings.stake) }} por operación y un retorno simulado del 80% en aciertos.
        </p>
        <p>
          La primera evaluación será al cierre de la próxima vela. El bot seguirá activo al cerrar la
          página. Puedes detenerlo desde la terminal. Cambiar la vista del gráfico no cambia el activo
          del bot.
        </p>
        <button
          class="primary"
          @click="
            dialog?.close();
            bot('start')
          "
        >
          Iniciar en el simulador
        </button>
      </template>
      <template v-else-if="modal === 'Cuenta REAL'">
        <p>
          Abre <strong>iqoption.com</strong> en otra pestaña e inicia sesión con tu cuenta habitual.
          Para practicar, elige el saldo DEMO dentro de IQ Option.
        </p>
        <IQOptionLogin />
        <p class="hint">
          La sesión se gestiona en IQ Option. Angelo no recibe tus credenciales ni tu saldo y no puede
          operar con dinero real.
        </p>
      </template>
      <template v-else-if="modal === 'Saldo local'">
        <p v-if="state">Simulador local · {{ money(state.portfolio.balance) }} USD</p>
        <p>
          Saldo inicial de $10,000.00 con 128 operaciones de ejemplo. Los movimientos del bot se
          identifican en el historial.
        </p>
        <button
          class="link"
          @click="
            dialog?.close();
            go('Operaciones')
          "
        >
          Ver historial
        </button>
      </template>
      <template v-else-if="modal === 'Señal de IA'">
        <p>
          <strong>Subida</strong> significa que la IA prevé que la próxima vela cierre por encima del
          cierre actual. <strong>Bajada</strong> indica que prevé un cierre por debajo.
          <strong>Esperar</strong> significa que no hay señal de entrada en ninguna dirección.
        </p>
        <p>
          Cada modelo estima las probabilidades de subida, bajada y movimiento neutral. La IA promedia
          esas probabilidades por separado. El promedio más alto es la confianza de la señal.
        </p>
        <p>
          Si gana la opción neutral o la confianza queda por debajo del mínimo del
          {{ Math.round((state?.settings.threshold ?? 0) * 100) }}%, la IA indica esperar.
          La señal se actualiza al cierre de cada vela y no garantiza resultados.
        </p>
      </template>
      <div v-else-if="modal === 'Actividad'">
        <details v-for="ev in state?.events" :key="ev.at">
          <summary>
            {{ ev.event }}<small>{{ dateTime(ev.at) }}</small>
          </summary>
          <pre>{{ JSON.stringify(ev.details, null, 2) }}</pre>
        </details>
      </div>
    </div>
  </dialog>
</template>
