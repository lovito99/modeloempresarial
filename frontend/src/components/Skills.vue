<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import {
  ScanSearch,
  Newspaper,
  Timer,
  LogOut,
  History,
  ShieldCheck,
  PiggyBank,
  Send,
  BellRing,
  ChartColumn,
  Landmark,
} from 'lucide-vue-next'
import type { Analysis, Market, State } from '../data'
import './skills/skills.css'
import ChartScanner from './skills/ChartScanner.vue'
import NewsMonitor from './skills/NewsMonitor.vue'
import EntryTimer from './skills/EntryTimer.vue'
import ExitPlanner from './skills/ExitPlanner.vue'
import TimeMachine from './skills/TimeMachine.vue'
import RiskManager from './skills/RiskManager.vue'
import BudgetManager from './skills/BudgetManager.vue'
import OrderExecutor from './skills/OrderExecutor.vue'
import PriceAlerts from './skills/PriceAlerts.vue'
import EarningsAnalyst from './skills/EarningsAnalyst.vue'
import PelosiTracker from './skills/PelosiTracker.vue'
const props = defineProps<{ state: State; market: Market; analysis?: Analysis; time: number }>()
const emit = defineEmits<{ reload: []; open: [Market]; go: [string] }>()
const skills = [
  { name: 'Chart Scanner', icon: ScanSearch, view: ChartScanner, real: false },
  { name: 'News Monitor', icon: Newspaper, view: NewsMonitor, real: true },
  { name: 'Entry Timer', icon: Timer, view: EntryTimer, real: false },
  { name: 'Exit Planner', icon: LogOut, view: ExitPlanner, real: false },
  { name: 'Time Machine', icon: History, view: TimeMachine, real: false },
  { name: 'Risk Manager', icon: ShieldCheck, view: RiskManager, real: false },
  { name: 'Budget Manager', icon: PiggyBank, view: BudgetManager, real: false },
  { name: 'Order Executor', icon: Send, view: OrderExecutor, real: false },
  { name: 'Price Alerts', icon: BellRing, view: PriceAlerts, real: false },
  { name: 'Earnings Analyst', icon: ChartColumn, view: EarningsAnalyst, real: true },
  { name: 'Pelosi Tracker', icon: Landmark, view: PelosiTracker, real: true },
]
const active = ref(Math.min(Number(localStorage.getItem('skill') ?? 0) || 0, skills.length - 1))
watch(active, (i) => {
  localStorage.setItem('skill', String(i))
  window.scrollTo(0, 0)
})
const minute = computed(() => Math.floor(props.time / 60))
</script>
<template>
  <div class="skills">
    <div class="list" role="navigation" aria-label="Skills">
      <button
        v-for="(s, i) in skills"
        :key="s.name"
        :aria-current="active === i ? 'true' : undefined"
        @click="active = i"
      >
        <span class="n">{{ String(i + 1).padStart(2, '0') }}</span>
        <component :is="s.icon" :size="16" />
        <span class="name">{{ s.name }}</span>
        <i v-if="s.real" title="Datos reales externos">real</i>
      </button>
      <p class="hint">
        <i>real</i> usa fuentes públicas externas. El resto usa {{ state.account === 'deriv' ? 'Deriv DEMO y el historial de la API' : 'el simulador local' }}.
      </p>
    </div>
    <div class="skill">
      <section v-if="active===7 && state.account==='deriv'" class="panel box">
        <h2><Send :size="20" />Orden de Deriv DEMO · {{ market.symbol }}</h2>
        <p>Revisa el activo, el importe y la duración en la terminal. Cada contrato con saldo virtual requiere confirmación.</p>
        <button class="primary" @click="emit('go','Terminal')">Abrir orden DEMO</button>
      </section>
      <component v-else
        :is="skills[active].view"
        :state="state"
        :market="market"
        :analysis="analysis"
        :time="time"
        :minute="minute"
        :symbol="market.symbol"
        @reload="emit('reload')"
        @open="(m: Market) => emit('open', m)"
        @go="(p: string) => emit('go', p)"
        @skill="(i: number) => (active = i)"
      />
    </div>
  </div>
</template>
<style scoped>
.skills {
  display: grid;
  grid-template-columns: 250px minmax(0, 1fr);
  gap: var(--gap);
  align-items: start;
}
.list {
  display: grid;
  align-content: start;
  gap: 6px;
  position: sticky;
  top: 16px;
}
.list button {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: white;
  color: var(--ink);
  font-weight: 600;
  text-align: left;
}
.list button:hover {
  background: #f2f5fa;
}
.list button[aria-current] {
  border-color: var(--blue);
  color: var(--blue);
  background: #eef3fe;
}
.n {
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  font-size: 12px;
  min-width: 18px;
}
[aria-current] .n {
  color: var(--blue);
}
.name {
  flex: 1;
}
.list i {
  font-style: normal;
  font-size: 10px;
  font-weight: 650;
  text-transform: uppercase;
  color: #9a6700;
  background: #fff6db;
  padding: 2px 6px;
  border-radius: 5px;
}
@media (max-width: 860px) {
  .skills {
    grid-template-columns: minmax(0, 1fr);
  }
  .list {
    position: static;
    grid-template-columns: repeat(auto-fill, minmax(165px, 1fr));
  }
}
</style>
