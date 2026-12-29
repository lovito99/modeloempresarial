<script setup lang="ts">
import { pathFor } from '../../data'
defineOptions({ inheritAttrs: false })
import { ref } from 'vue'
import { ShieldCheck } from 'lucide-vue-next'
import { money, type State } from '../../data'
import { useRemote } from './remote'
type Report = {
  trades: number
  wins: number
  winRate: number
  breakEven: number
  averageWin: number
  averageLoss: number
  expectancy: number
  profitFactor: number | null
  maxDrawdown: number
  streak: number
  worstStreak: number
  kelly: number
  suggestedStake: number
  usage: Record<'daily' | 'open' | 'exposure' | 'weekly' | 'monthly' | 'target', number | null>
}
const props = defineProps<{ state: State }>()
const emit = defineEmits<{ go: [string] }>()
const samples = ref(false)
const { data, error } = useRemote<Report>(
  () => pathFor(props.state, 'risk/report?samples=') + (samples.value ? 1 : 0),
  [() => props.state.trades.length, () => props.state.portfolio],
)
const pct = (n: number) => (n * 100).toFixed(1) + '%'
const labels: Record<string, string> = {
  daily: 'Pérdida diaria',
  open: 'Operaciones simultáneas',
  exposure: 'Exposición',
  weekly: 'Pérdida semanal',
  monthly: 'Presupuesto mensual',
}
const tone = (n: number) => (n >= 0.9 ? 'negative' : n >= 0.6 ? 'neutral' : 'positive')
</script>
<template>
  <div class="two">
    <section class="panel box">
      <h2><ShieldCheck :size="20" class="blue-text" />Risk Manager</h2>
      <label v-if="state.account==='local'" class="check"><input type="checkbox" v-model="samples" /> Incluir el historial de ejemplo</label>
      <p v-if="error" class="negative" role="alert">{{ error }}</p>
      <div v-else-if="!data" class="state" role="status">Calculando…</div>
      <div v-else-if="!data.trades" class="state">Aún no hay operaciones cerradas.</div>
      <template v-else>
        <div class="metric">Operaciones cerradas<b>{{ data.trades }} · {{ data.wins }} ganadas</b></div>
        <div class="metric">
          Tasa de acierto
          <b v-if="state.account==='deriv'">{{ pct(data.winRate) }}</b>
          <b v-else :class="data.winRate >= data.breakEven ? 'positive' : 'negative'"
            >{{ pct(data.winRate) }} (equilibrio {{ pct(data.breakEven) }})</b
          >
        </div>
        <div class="metric">Ganancia / pérdida media<b>{{ money(data.averageWin, true) }} / {{ money(data.averageLoss) }}</b></div>
        <div class="metric">Esperanza por operación<b :class="data.expectancy >= 0 ? 'positive' : 'negative'">{{ money(data.expectancy, true) }}</b></div>
        <div class="metric">Factor de beneficio<b>{{ data.profitFactor ?? '—' }}</b></div>
        <div class="metric">Caída máxima<b>{{ money(data.maxDrawdown) }}</b></div>
        <div class="metric">
          Racha actual / peor racha
          <b>{{ data.streak > 0 ? data.streak + ' ganadas' : -data.streak + ' perdidas' }} / {{ data.worstStreak }} perdidas</b>
        </div>
        <template v-if="state.account==='local'">
        <div class="metric">Fracción de Kelly<b :class="data.kelly > 0 ? 'positive' : 'negative'">{{ pct(data.kelly) }}</b></div>
        <div class="metric">
          Importe sugerido (½ Kelly)<b>{{ data.suggestedStake > 0 ? money(data.suggestedStake) : 'Sin ventaja medida' }}</b>
        </div>
        <p class="hint">
          Kelly mide la ventaja histórica con pago del 80%; no la garantiza. Con pocas operaciones el
          valor es inestable.
        </p>
        </template>
      </template>
    </section>
    <section class="panel box">
      <h2>Uso de los límites</h2>
      <template v-if="data">
        <template v-for="(label, key) in labels" :key="key">
          <div class="metric" v-if="data.usage[key as keyof Report['usage']] !== null">
            <span>{{ label }}</span>
            <span class="actions">
              <span class="bar"
                ><i
                  :class="tone(data.usage[key as keyof Report['usage']]!)"
                  :style="{ width: Math.min(100, data.usage[key as keyof Report['usage']]! * 100) + '%' }"
              /></span>
              <b>{{ pct(data.usage[key as keyof Report['usage']]!) }}</b>
            </span>
          </div>
        </template>
      </template>
      <div class="metric">Capital en riesgo<b>{{ money(state.portfolio.reserved) }}</b></div>
      <div class="actions">
        <button class="secondary" @click="emit('go', 'Riesgo')">Editar límites</button>
      </div>
    </section>
  </div>
</template>
<style scoped>
.check {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 12px 0;
}
.bar {
  width: 110px;
}
</style>
