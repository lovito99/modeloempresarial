<script setup lang="ts">
import { zoneLabel } from '../../time'
import { pathFor } from '../../data'
defineOptions({ inheritAttrs: false })
import { ref, computed } from 'vue'
import { PiggyBank } from 'lucide-vue-next'
import { api, money, type State } from '../../data'
const props = defineProps<{ state: State }>()
const emit = defineEmits<{ reload: [] }>()
const s = props.state.settings
const form = ref({
  dailyTarget: s.dailyTarget ?? 0,
  weeklyLoss: s.weeklyLoss ?? 0,
  monthlyBudget: s.monthlyBudget ?? 0,
})
const busy = ref(false),
  message = ref(''),
  failed = ref(false)
async function save() {
  busy.value = true
  message.value = ''
  failed.value = false
  try {
    await api(pathFor(props.state, 'budget'), form.value)
    message.value = 'Presupuesto guardado. Se aplicará a las nuevas órdenes.'
    emit('reload')
  } catch (e) {
    message.value = (e as Error).message
    failed.value = true
  } finally {
    busy.value = false
  }
}
const rows = computed(() => {
  const p = props.state.portfolio,
    st = props.state.settings
  return [
    { label: 'Hoy', value: p.daily, limit: st.dailyTarget, kind: 'target' },
    { label: 'Esta semana', value: p.weekly, limit: st.weeklyLoss, kind: 'loss' },
    { label: 'Este mes', value: p.monthly, limit: st.monthlyBudget, kind: 'loss' },
  ].map((r) => ({
    ...r,
    used: r.limit ? Math.min(1, Math.max(0, (r.kind === 'target' ? r.value : -r.value) / r.limit)) : 0,
  }))
})
</script>
<template>
  <div class="two">
    <form class="panel box" @submit.prevent="save">
      <h2><PiggyBank :size="20" class="blue-text" />Budget Manager</h2>
      <p>
        Topes por periodo en {{ zoneLabel }} (la semana empieza el lunes). Con 0 la regla queda desactivada. Al
        alcanzarse, se bloquean nuevas entradas.
      </p>
      <fieldset class="fields" :disabled="busy">
        <label>Objetivo diario (USD)<input type="number" min="0" max="100000" step="1" required v-model.number="form.dailyTarget" /></label>
        <label>Pérdida semanal máx. (USD)<input type="number" min="0" max="100000" step="1" required v-model.number="form.weeklyLoss" /></label>
        <label>Presupuesto mensual (USD)<input type="number" min="0" max="1000000" step="1" required v-model.number="form.monthlyBudget" /></label>
      </fieldset>
      <button class="primary" :disabled="busy">Guardar presupuesto</button>
      <p v-if="message" :class="failed ? 'negative' : 'positive'" role="status">{{ message }}</p>
    </form>
    <section class="panel box">
      <h2>Progreso</h2>
      <div class="metric" v-for="r in rows" :key="r.label">
        <span>{{ r.label }} <b :class="r.value >= 0 ? 'positive' : 'negative'">{{ money(r.value, true) }}</b></span>
        <span class="actions" v-if="r.limit">
          <span class="bar"><i :class="r.kind === 'target' ? 'positive' : 'negative'" :style="{ width: r.used * 100 + '%' }" /></span>
          <small>{{ r.kind === 'target' ? 'de ' : 'de -' }}{{ money(r.limit) }}</small>
        </span>
        <small v-else class="hint">Sin límite</small>
      </div>
      <p class="hint">{{ state.account === 'deriv' ? 'Solo incluye contratos DEMO registrados en Angelo.' : 'Incluye el historial de ejemplo.' }}</p>
    </section>
  </div>
</template>
<style scoped>
.bar {
  width: 110px;
}
</style>
