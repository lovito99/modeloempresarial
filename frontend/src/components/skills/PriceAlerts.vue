<script setup lang="ts">
import { dateTime, zoneLabel } from '../../time'
import { pathFor } from '../../data'
defineOptions({ inheritAttrs: false })
import { ref, computed, watch } from 'vue'
import { BellRing, Trash2 } from 'lucide-vue-next'
import { api, price, symbolsFor, type Market, type ScanRow, type State } from '../../data'
import { useRemote } from './remote'
const props = defineProps<{ state: State; market: Market; minute: number }>()
const emit = defineEmits<{ reload: [] }>()
const scan = useRemote<ScanRow[]>(() => pathFor(props.state, 'scan'), [() => props.minute])
const form = ref({ symbol: props.market.symbol, condition: 'above', price: 0 })
const current = computed(() => scan.data.value?.find((r) => r.symbol === form.value.symbol && r.period === 1))
watch(current, (q) => {
  if (q && !form.value.price) form.value.price = Number(price(q.price))
})
const immediate = computed(
  () =>
    !!current.value &&
    (form.value.condition === 'above' ? current.value.price >= form.value.price : current.value.price <= form.value.price),
)
const busy = ref(false),
  message = ref(''),
  failed = ref(false)
async function call(path: string, body: object, ok: string) {
  busy.value = true
  message.value = ''
  failed.value = false
  try {
    await api(pathFor(props.state,path), body)
    message.value = ok
    emit('reload')
  } catch (e) {
    message.value = (e as Error).message
    failed.value = true
  } finally {
    busy.value = false
  }
}
const permission = ref(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)
async function allow() {
  permission.value = await Notification.requestPermission()
}
const active = computed(() => props.state.alerts.filter((a) => !a.triggered_at))
const fired = computed(() => props.state.alerts.filter((a) => a.triggered_at))
const when = (s: string) => dateTime(s) + ' ' + zoneLabel.value
</script>
<template>
  <div class="two">
    <form
      class="panel box"
      @submit.prevent="call('alerts', form, 'Alerta creada. Se revisa con cada cierre de minuto.')"
    >
      <h2><BellRing :size="20" class="blue-text" />Price Alerts</h2>
      <p>
        Avisa cuando el cierre de 1 minuto cruza un precio. Las alertas siguen activas aunque cierres la
        página; el aviso aparece en la campana de actividad.
      </p>
      <fieldset class="fields" :disabled="busy">
        <label
          >Par<select v-model="form.symbol" @change="form.price = 0">
            <option v-for="s in symbolsFor(state)" :key="s">{{ s }}</option>
          </select></label
        >
        <label
          >Condición<select v-model="form.condition">
            <option value="above">Sube hasta</option>
            <option value="below">Baja hasta</option>
          </select></label
        >
        <label>Precio<input type="number" step="any" min="0" required v-model.number="form.price" /></label>
      </fieldset>
      <div class="metric">Último cierre (1m)<b>{{ current ? price(current.price) : '…' }}</b></div>
      <p v-if="immediate" class="neutral">El precio ya cumple la condición: saltará en el próximo minuto.</p>
      <div class="actions">
        <button class="primary" :disabled="busy || form.price <= 0">Crear alerta</button>
        <button v-if="permission === 'default'" type="button" class="secondary" @click="allow">
          Activar notificaciones del navegador
        </button>
        <small v-else-if="permission === 'granted'" class="hint">Notificaciones del navegador activas.</small>
      </div>
      <p v-if="message" :class="failed ? 'negative' : 'positive'" role="status">{{ message }}</p>
    </form>
    <section class="panel box">
      <h2>Alertas</h2>
      <div v-if="!state.alerts.length" class="state">No hay alertas.</div>
      <h3 v-if="active.length">Activas ({{ active.length }}/20)</h3>
      <div class="metric" v-for="a in active" :key="a.id">
        <span>{{ a.symbol }} {{ a.condition === 'above' ? '≥' : '≤' }} <b>{{ price(a.price) }}</b></span>
        <button class="icon" :aria-label="'Eliminar alerta ' + a.id" :disabled="busy" @click="call('alerts/delete', { id: a.id }, 'Alerta eliminada.')">
          <Trash2 :size="17" />
        </button>
      </div>
      <h3 v-if="fired.length">Disparadas</h3>
      <div class="metric" v-for="a in fired" :key="a.id">
        <span
          >{{ a.symbol }} {{ a.condition === 'above' ? '≥' : '≤' }} {{ price(a.price) }} ·
          <b class="positive">{{ price(a.triggered_price!) }}</b><br /><small class="hint">{{ when(a.triggered_at!) }}</small></span
        >
        <button class="icon" :aria-label="'Eliminar alerta ' + a.id" :disabled="busy" @click="call('alerts/delete', { id: a.id }, 'Alerta eliminada.')">
          <Trash2 :size="17" />
        </button>
      </div>
    </section>
  </div>
</template>
