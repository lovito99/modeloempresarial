<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { api, money, clock } from '../data'
import { zoneLabel } from '../time'

type Contract = {
  contract_id: string
  symbol: string
  side: 'BUY' | 'SELL'
  buy_price: number
  payout: number
  expiry: number
  closed_at: number | null
  status: string
  profit: number | null
  bid?: number | null
  quoteUnavailable?: boolean
}
type Receipt = { contractId: number; soldFor: number; profit: number; closedAt: number }

const props = defineProps<{ connected: boolean; busy: boolean }>()
const emit = defineEmits<{ sold: [] }>()
const contracts = ref<Contract[]>([])
const dialog = ref<HTMLDialogElement>()
const selected = ref<Contract>()
const pending = ref(false)
const loading = ref(true)
const error = ref('')
const notice = ref('')
const now = ref(Date.now() / 1000)
const timer = window.setInterval(() => { now.value = Date.now() / 1000 }, 1000)
let poll: number
let request = 0
let disposed = false

const side = (c: Contract) => c.side === 'BUY' ? 'Subida' : 'Bajada'
const tone = (n: number) => n > 0 ? 'positive' : n < 0 ? 'negative' : ''
const net = (c: Contract) => Math.round((Number(c.bid) - c.buy_price) * 100) / 100
function available(c: Contract) {
  return props.connected && !loading.value && !error.value && c.status === 'open' && c.expiry > now.value && Number(c.bid) > 0
}
function reason(c: Contract) {
  if (!props.connected) return 'Sin conexión'
  if (now.value >= c.expiry) return 'Liquidando…'
  if (loading.value || error.value || c.quoteUnavailable) return 'Sin cotización'
  return 'Cierre no disponible'
}

async function load() {
  clearTimeout(poll)
  if (disposed || !props.connected || pending.value) return
  const id = ++request
  try {
    const rows = await api<Contract[]>('deriv/trades')
    if (id !== request) return
    contracts.value = rows
    error.value = ''
  } catch {
    if (id === request) error.value = 'No se pudieron actualizar los contratos. Reintentando…'
  } finally {
    if (id === request) {
      loading.value = false
      poll = window.setTimeout(load, contracts.value.some(c => c.status === 'open') ? 3000 : 10000)
    }
  }
}
defineExpose({ load })
watch(() => props.connected, connected => {
  if (connected) void load()
  else {
    loading.value = true
    ++request
    clearTimeout(poll)
    dialog.value?.close()
  }
}, { immediate: true })
onUnmounted(() => {
  disposed = true
  ++request
  clearInterval(timer)
  clearTimeout(poll)
})

// Freeze the user's minimum while the table keeps receiving new quotes.
const canConfirm = computed(() => {
  const original = selected.value
  const latest = contracts.value.find(c => c.contract_id === original?.contract_id)
  return !!(original && latest && available(latest) && Number(latest.bid) >= Number(original.bid))
})
async function review(c: Contract) {
  if (pending.value || !available(c)) return
  selected.value = c
  notice.value = ''
  await nextTick()
  dialog.value?.showModal()
}
async function sell() {
  const c = selected.value
  if (!c || pending.value || props.busy || !canConfirm.value) return
  pending.value = true
  ++request
  clearTimeout(poll)
  try {
    const receipt = await api<Receipt>('deriv/sell', {
      contractId: Number(c.contract_id), minimum: c.bid, confirm: true,
    })
    const row = contracts.value.find(row => row.contract_id === c.contract_id)
    if (row) Object.assign(row, { status: 'sold', profit: receipt.profit, closed_at: receipt.closedAt })
    notice.value = `Contrato ${receipt.contractId} cerrado por ${money(receipt.soldFor)}. Resultado neto ${money(receipt.profit, true)}.`
    emit('sold')
  } catch (e) {
    notice.value = `Cierre sin confirmar. ${(e as Error).message} Revisa el estado del contrato.`
    contracts.value = contracts.value.map(row => row.contract_id === c.contract_id
      ? { ...row, bid: null, quoteUnavailable: true } : row)
  } finally {
    pending.value = false
    dialog.value?.close()
    void load()
  }
}
</script>

<template>
  <section class="panel box contracts">
    <h2>Contratos DEMO</h2>
    <p v-if="notice" role="status" class="notice">{{ notice }}</p>
    <p v-if="!connected" role="alert">Sin conexión. Las ofertas de cierre están pausadas.</p>
    <p v-else-if="error" role="alert">{{ error }}</p>
    <p v-else-if="loading" role="status">Consultando contratos…</p>
    <div v-else-if="!contracts.length" class="state">Todavía no hay contratos.</div>
    <template v-if="contracts.length">
      <p class="hint" v-if="contracts.some(c => c.status === 'open')">
        El resultado estimado es la oferta de cierre menos el importe pagado. Solo puedes cerrar si Deriv ofrece la venta anticipada.
      </p>
      <div class="table-wrap">
        <table aria-label="Contratos DEMO">
          <thead>
            <tr>
              <th>Contrato</th><th>Orden</th><th class="num">Importe</th><th class="num">Pago si acierta</th>
              <th>Vence ({{ zoneLabel }})</th><th class="num">Resultado neto</th><th class="num">Cierre</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in contracts" :key="c.contract_id">
              <td data-label="Contrato">{{ c.contract_id }}</td>
              <td data-label="Orden">{{ side(c) }} · {{ c.symbol }}</td>
              <td data-label="Importe" class="num">{{ money(c.buy_price) }}</td>
              <td data-label="Pago si acierta" class="num">{{ money(c.payout) }}</td>
              <td :data-label="'Vence (' + zoneLabel + ')'">{{ clock(c.expiry) }}</td>
              <td data-label="Resultado neto" class="num">
                <b v-if="c.profit !== null" :class="tone(c.profit)">{{ money(c.profit, true) }}</b>
                <span v-else-if="available(c)"><small>Est.</small> <b :class="tone(net(c))">{{ money(net(c), true) }}</b></span>
                <span v-else>Abierto</span>
              </td>
              <td data-label="Cierre" class="num">
                <span v-if="c.status === 'sold'">Vendido {{ c.closed_at ? clock(c.closed_at) : '' }}</span>
                <span v-else-if="c.status !== 'open'">Finalizado</span>
                <button v-else-if="available(c)" class="secondary" :disabled="busy || pending"
                  :aria-label="'Cerrar contrato ' + c.contract_id + ' por ' + money(Number(c.bid))" @click="review(c)">
                  Cerrar por {{ money(Number(c.bid)) }}
                </button>
                <small v-else>{{ reason(c) }}</small>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <slot />
    <dialog ref="dialog" aria-labelledby="close-title" @cancel="pending && $event.preventDefault()" @close="selected = undefined">
      <div class="dialog-body" v-if="selected">
        <h2 id="close-title">Cerrar contrato DEMO</h2>
        <p>{{ side(selected) }} · {{ selected.symbol }} · #{{ selected.contract_id }}</p>
        <div class="metric">Importe pagado <b>{{ money(selected.buy_price) }}</b></div>
        <div class="metric">Oferta de cierre <b>{{ money(Number(selected.bid)) }}</b></div>
        <div class="metric">
          {{ net(selected) < 0 ? 'Pérdida estimada' : net(selected) > 0 ? 'Ganancia estimada' : 'Resultado estimado' }}
          <b :class="tone(net(selected))">{{ money(net(selected), true) }}</b>
        </div>
        <p v-if="!canConfirm && !pending" role="alert">La oferta cambió o dejó de estar disponible. Revisa la tabla.</p>
        <p v-else>Solo se venderá por {{ money(Number(selected.bid)) }} o más. Una vez cerrado, el contrato no se puede reabrir.</p>
        <div class="actions">
          <button class="secondary" autofocus :disabled="pending" @click="dialog?.close()">Cancelar</button>
          <button class="primary" :disabled="pending || busy || !canConfirm" @click="sell">
            {{ pending ? 'Cerrando…' : 'Confirmar cierre' }}
          </button>
        </div>
      </div>
    </dialog>
  </section>
</template>

<style scoped>
small { color: var(--muted); font-size: 12px; }
td .secondary { color: var(--blue); height: 34px; padding: 0 12px; }
.actions { justify-content: flex-end; flex-wrap: wrap; gap: 8px; }
@media (max-width: 920px) {
  .contracts thead { position: absolute; clip-path: inset(50%); width: 1px; overflow: hidden; }
  .contracts tr { display: block; padding: 12px 0; border-bottom: 1px solid var(--line); }
  .contracts td {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    white-space: normal;
    overflow-wrap: anywhere;
    padding: 5px 0;
    border: 0;
  }
  .contracts td::before { content: attr(data-label); color: var(--muted); font-size: 12px; }
}
</style>
