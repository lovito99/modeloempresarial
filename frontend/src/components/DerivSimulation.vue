<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChartNoAxesCombined, Play } from 'lucide-vue-next'
import { api, timeLabel } from '../data'
import type { Run } from './simulationHistory'
import DerivSimulationResult from './DerivSimulationResult.vue'

const props = defineProps<{ symbol: string; name: string; period: number; history: Run[]; loading: boolean }>()
const emit = defineEmits<{ saved: [] }>()
const stake = ref(1), payout = ref(80)
const busy = ref(false), error = ref('')
const runs = computed(() => props.history.filter(r => r.symbol === props.symbol && r.period === props.period))
const selected = ref<number>()
const run = computed(() => runs.value.find(r => r.id === selected.value) ?? runs.value[0])

async function simulate() {
  busy.value = true
  error.value = ''
  try {
    const result = await api<Run>('deriv/simulations', {
      symbol: props.symbol, period: props.period, stake: stake.value, payout: payout.value / 100,
    })
    selected.value = result.id
    emit('saved')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="panel box">
    <div class="section-head">
      <h2><ChartNoAxesCombined :size="20" class="blue-text" />Simulación histórica · {{ name }} · {{ timeLabel(period) }}</h2>
      <span class="badge neutral">Sin enviar órdenes</span>
    </div>
    <p>Compara los seis modelos del Taller 8 con hasta 1800 velas cerradas de Deriv. Cada predicción dura una vela. El saldo DEMO se mantiene intacto.</p>
    <form @submit.prevent="simulate">
      <fieldset class="fields" :disabled="busy">
        <label>Importe simulado (USD)<input required type="number" min="0.01" step="0.01" max="1000" v-model.number="stake" /></label>
        <label>Ganancia por acierto (%)<input required type="number" min="0.01" step="0.01" max="100" v-model.number="payout" /></label>
        <button class="primary"><Play :size="15" />{{ busy ? 'Simulando…' : 'Simular y guardar' }}</button>
      </fieldset>
    </form>
    <p role="alert" class="negative" v-if="error">{{ error }}</p>
    <p role="status" v-if="loading">Buscando simulaciones guardadas…</p>
    <div v-else-if="run">
      <div class="section-head">
        <label>Historial guardado
          <select :value="run.id" @change="selected = Number(($event.target as HTMLSelectElement).value)" :disabled="busy">
            <option v-for="r in runs" :key="r.id" :value="r.id">{{ r.scenario ? 'Escenario ' + r.scenario : 'Prueba #' + r.id }} · {{ new Date(r.created).toLocaleString('es-PE') }}</option>
          </select>
        </label>
      </div>
      <DerivSimulationResult :key="run.id" :run="run" />
    </div>
    <p class="hint" v-else-if="!error">Todavía no hay simulaciones para este activo e intervalo.</p>
  </section>
</template>

<style scoped>
.section-head { gap: 12px; flex-wrap: wrap; }
.fields { align-items: end; }
.skill p.negative { color: #c12840; }
select { max-width: 100%; }
</style>
