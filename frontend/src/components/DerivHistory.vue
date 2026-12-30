<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { History, RefreshCw, X } from 'lucide-vue-next'
import { money, timeLabel } from '../data'
import { dateTime, zoneLabel } from '../time'
import DerivSimulationResult from './DerivSimulationResult.vue'
import type { Run } from './simulationHistory'

const props = defineProps<{ history: Run[]; loading: boolean; error: string }>()
defineEmits<{ reload: [] }>()
const asset = ref(''), trend = ref('')
const active = ref<Run>()
const dialog = ref<HTMLDialogElement>(), list = ref<HTMLDivElement>()
const label = (symbol: string) => symbol.replace(/^frx([A-Z]{3})([A-Z]{3})$/, '$1/$2')
const movement = (r: Run) => r.change_pct == null ? '—' :
  r.change_pct > 0.1 ? 'Alcista' : r.change_pct < -0.1 ? 'Bajista' : 'Lateral'
const assets = computed(() => [...new Set(props.history.map(r => r.symbol))].sort())
const models = computed(() => [...new Set(props.history.flatMap(r => r.metrics.map(m => m.name)))].filter(n => n !== 'Cero'))
const rows = computed(() => props.history.filter(r =>
  (!asset.value || r.symbol === asset.value) && (!trend.value || movement(r) === trend.value)
).map(run => ({
  run,
  results: models.value.map(name => run.metrics.find(m => m.name === name)),
})))
watch([asset, trend], () => list.value?.scrollTo(0, 0))
async function show(run: Run) {
  active.value = run
  await nextTick()
  dialog.value?.showModal()
}
</script>

<template>
  <section class="history" aria-label="Pruebas históricas">
    <div class="section-head">
      <h2><History :size="19" class="blue-text" />Pruebas históricas
        <span class="count" role="status">{{ rows.length === history.length ? history.length : rows.length + ' de ' + history.length }}</span>
      </h2>
      <div class="filters">
        <select v-model="asset" aria-label="Filtrar pruebas por activo">
          <option value="">Todos los activos</option>
          <option v-for="s in assets" :key="s" :value="s">{{ label(s) }} ({{ history.filter(r => r.symbol === s).length }})</option>
        </select>
        <select v-model="trend" aria-label="Filtrar pruebas por movimiento">
          <option value="">Todos los movimientos</option>
          <option>Alcista</option><option>Bajista</option><option>Lateral</option>
        </select>
        <button class="secondary" :disabled="loading" aria-label="Actualizar pruebas" @click="$emit('reload')">
          <RefreshCw :size="16" />
        </button>
      </div>
    </div>
    <p class="hint">Neto simulado en USD por modelo. Selecciona una prueba para ver los aciertos y descargar los pronósticos. Estas pruebas no afectan el saldo DEMO.</p>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="loading" role="status">Consultando pruebas…</p>
    <p v-else-if="!rows.length && !error">{{ history.length ? 'No hay pruebas con esos filtros.' : 'Todavía no hay pruebas guardadas.' }}</p>
    <div v-if="rows.length" ref="list" class="results" tabindex="0" role="region" aria-label="Todas las pruebas guardadas">
      <table>
        <thead><tr>
          <th>Prueba</th><th>Activo</th><th>Fin ({{ zoneLabel }})</th><th>Movimiento</th>
          <th v-for="name in models" :key="name" class="num">{{ name }}</th>
        </tr></thead>
        <tbody>
          <tr v-for="{ run, results } in rows" :key="run.id">
            <td><button class="link" @click="show(run)">{{ run.scenario ? 'Escenario ' + run.scenario : 'Prueba #' + run.id }}</button></td>
            <td>{{ label(run.symbol) }} · {{ timeLabel(run.period) }}</td>
            <td>{{ dateTime(run.last_ts + 60 * run.period).slice(0,16) }}</td>
            <td>{{ movement(run) }}</td>
            <td v-for="(m, i) in results" :key="models[i]" :data-model="models[i]" class="num"
              :class="{positive: m && m.net > 0, negative: m && m.net < 0}">
              {{ m?.trades ? money(m.net, true) : '—' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <dialog ref="dialog" aria-labelledby="run-heading" @close="active = undefined">
      <div class="dialog-body" v-if="active">
        <div class="section-head">
          <h2 id="run-heading">{{ active.scenario ? 'Escenario ' + active.scenario + ' · ' : '' }}{{ label(active.symbol) }} · {{ timeLabel(active.period) }}</h2>
          <button aria-label="Cerrar detalle" class="icon" autofocus @click="dialog?.close()"><X :size="18" /></button>
        </div>
        <p v-if="active.test_ts">Período evaluado del {{ dateTime(active.test_ts).slice(0,16) }} al {{ dateTime(active.last_ts + 60 * active.period).slice(0,16) }} ({{ zoneLabel }}).</p>
        <DerivSimulationResult :run="active" />
      </div>
    </dialog>
  </section>
</template>

<style scoped>
.history { margin-top: 24px; border-top: 1px solid var(--line); padding-top: 22px; }
.section-head, .filters { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.count { background: #ebf2ff; color: var(--blue); padding: 4px 9px; border-radius: 6px; font-size: 13px; }
.filters select, .filters button { font-size: 13px; height: 36px; padding: 0 10px; }
.results { max-height: 465px; overflow: auto; font-size: 13px; }
.results th { position: sticky; top: 0; background: #f5f7fb; z-index: 1; }
.results tbody tr:hover { background: #f7faff; }
dialog { width: min(870px, 94vw); }
dialog .section-head { flex-wrap: nowrap; }
dialog button { flex-shrink: 0; }
@media(max-width:1100px) {
  .results thead { position: absolute; width: 1px; clip-path: inset(50%); overflow: hidden; }
  .results tr { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 14px; border-bottom: 1px solid var(--line); padding: 14px 0; }
  .results td { padding: 0; border: 0; white-space: normal; }
  .results td:nth-child(even) { text-align: right; }
  .results td.num { display: flex; gap: 4px; justify-content: space-between; flex-wrap: wrap; }
  .results td.num::before { content: attr(data-model); color: var(--muted); }
  .results table { table-layout: fixed; }
}
@media(max-width:580px) {
  .filters { width: 100%; }
  .filters select { flex: 1 1 170px; }
  .dialog-body { padding: 16px; }
  .results td.num { display: grid; text-align: left; }
  .results td.num:nth-child(even) { justify-content: end; text-align: right; }
}
</style>
