<script setup lang="ts">
defineOptions({ inheritAttrs: false })
import { ref, computed } from 'vue'
import { Send, ArrowUpRight, ArrowDownRight } from 'lucide-vue-next'
import {
  api,
  color,
  countdown,
  direction,
  money,
  periods,
  price,
  riskBlock,
  symbols,
  timeLabel,
  type Analysis,
  type Market,
  type State,
} from '../../data'
import { useRemote } from './remote'
const props = defineProps<{ state: State; market: Market; time: number; minute: number }>()
const emit = defineEmits<{ reload: [] }>()
const form = ref({ ...props.market, stake: props.state.settings.stake })
const side = ref<'BUY' | 'SELL' | ''>('')
const quote = useRemote<Analysis>(
  () => 'market?' + new URLSearchParams({ symbol: form.value.symbol, period: String(form.value.period) }),
  [() => props.minute],
)
const last = computed(() => quote.data.value?.candles.at(-1))
const block = computed(() =>
  riskBlock(props.state.settings, props.state.portfolio, props.state.stopped, form.value.stake),
)
const busy = ref(false),
  message = ref(''),
  failed = ref(false)
async function send() {
  if (!side.value) return
  busy.value = true
  message.value = ''
  failed.value = false
  try {
    const r = await api<{ id: number; entry: number }>('order', {
      account: 'local',
      market: { symbol: form.value.symbol, period: form.value.period },
      side: side.value,
      stake: form.value.stake,
    })
    message.value = `Orden #${r.id} abierta a ${price(r.entry)} en el simulador.`
    emit('reload')
  } catch (e) {
    message.value = (e as Error).message
    failed.value = true
  } finally {
    side.value = ''
    busy.value = false
  }
}
const manual = computed(() => props.state.trades.filter((t) => t.source === 'manual').slice(0, 8))
const step = computed(() => form.value.period * 60)
</script>
<template>
  <div class="two">
    <section class="panel box">
      <h2><Send :size="20" class="blue-text" />Order Executor</h2>
      <p>
        Órdenes manuales en el <b>simulador local</b>: entran al precio del último cierre y se liquidan
        al cierre de la vela en curso, con los mismos límites que el bot. Sin dinero real.
      </p>
      <fieldset class="fields" :disabled="busy">
        <label
          >Activo<select v-model="form.symbol">
            <option v-for="s in symbols" :key="s">{{ s }}</option>
          </select></label
        >
        <label
          >Intervalo<select v-model="form.period">
            <option v-for="p in periods" :key="p" :value="p">{{ timeLabel(p) }}</option>
          </select></label
        >
        <label>Importe (USD)<input type="number" min="1" max="1000" step="1" required v-model.number="form.stake" /></label>
      </fieldset>
      <div class="metric">Precio de entrada<b>{{ last ? price(last.close) : '…' }}</b></div>
      <div class="metric">
        Señal de IA
        <b v-if="quote.data.value" :class="color(quote.data.value.side)"
          >{{ direction(quote.data.value.side) }} · {{ quote.data.value.confidence.toFixed(1) }}%</b
        >
      </div>
      <div class="metric">Vence en<b>{{ countdown(step - (time % step)) }}</b></div>
      <div class="metric">Pago si acierta<b class="positive">{{ money(form.stake * 0.8, true) }}</b></div>
      <p v-if="block" class="negative">{{ block }}</p>
      <div class="actions" v-if="!side">
        <button class="primary buy" :disabled="busy || !!block || !last" @click="side = 'BUY'"><ArrowUpRight :size="17" />Comprar</button>
        <button class="primary sell" :disabled="busy || !!block || !last" @click="side = 'SELL'"><ArrowDownRight :size="17" />Vender</button>
      </div>
      <div class="actions" v-else>
        <button class="primary" :disabled="busy" @click="send">
          Confirmar {{ direction(side).toLowerCase() }} de {{ money(form.stake) }}
        </button>
        <button class="secondary" :disabled="busy" @click="side = ''">Cancelar</button>
      </div>
      <p v-if="message" :class="failed ? 'negative' : 'positive'" role="status">{{ message }}</p>
    </section>
    <section class="panel box">
      <h2>Órdenes manuales recientes</h2>
      <div v-if="!manual.length" class="state">Todavía no hay órdenes manuales.</div>
      <div class="table-wrap" v-else>
        <table>
          <thead>
            <tr><th>#</th><th>Orden</th><th class="num">Entrada</th><th class="num">Resultado</th></tr>
          </thead>
          <tbody>
            <tr v-for="t in manual" :key="t.id">
              <td>{{ t.id }}</td>
              <td>{{ direction(t.side) }} {{ t.symbol }} · {{ timeLabel(t.period) }}</td>
              <td class="num">{{ price(t.entry) }}</td>
              <td class="num" :class="t.profit === null ? '' : t.profit > 0 ? 'positive' : 'negative'">
                {{ t.profit === null ? 'Abierta' : money(t.profit, true) }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
<style scoped>
.buy {
  background: #16a34a;
}
.sell {
  background: #e5484d;
}
</style>
