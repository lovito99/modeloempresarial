<script setup lang="ts">
defineOptions({ inheritAttrs: false })
import { ref } from 'vue'
import { Landmark, ExternalLink, Search } from 'lucide-vue-next'
import { usd } from '../../data'
import { useRemote } from './remote'
type Transaction = {
  owner: string
  asset: string
  ticker: string | null
  kind: string
  type: string
  date: string
  notified: string
  amount_min: number | null
  amount_max: number | null
  description: string
}
type Filing = { doc_id: string; filed: string; name: string; district: string; url: string; transactions: Transaction[]; readable: boolean }
type Tracker = {
  member: string
  source: string
  note: string
  filings: Filing[]
  tickers: { ticker: string; asset: string; buys: number; sells: number; amount_min: number; last: string }[]
}
const input = ref('Pelosi'),
  member = ref('Pelosi')
const { data, error, busy } = useRemote<Tracker>(() => 'congress?' + new URLSearchParams({ member: member.value }))
const kinds: Record<string, string> = { ST: 'Acción', OP: 'Opción', AB: 'Activo privado', GS: 'Bono público', EF: 'ETF', OT: 'Otro' }
const range = (t: Transaction) =>
  t.amount_min === null ? 'Ver informe' : usd(t.amount_min) + (t.amount_max ? ' – ' + usd(t.amount_max) : '+')
function search() {
  if (/^[A-Za-zÁÉÍÓÚáéíóúÑñ' -]{2,40}$/.test(input.value.trim())) member.value = input.value.trim()
}
const tone = (type: string) => (type === 'Compra' ? 'positive' : type.startsWith('Venta') ? 'negative' : 'neutral')
</script>
<template>
  <div class="skill">
    <section class="panel box">
      <h2><Landmark :size="20" class="blue-text" />Pelosi Tracker</h2>
      <p>
        Operaciones bursátiles declaradas por miembros de la Cámara de Representantes de EE. UU. en sus
        informes oficiales (Periodic Transaction Reports, Ley STOCK). Busca por apellido.
      </p>
      <form class="actions" @submit.prevent="search">
        <input v-model="input" aria-label="Apellido del congresista" maxlength="40" />
        <button class="primary" :disabled="busy"><Search :size="16" />Buscar</button>
      </form>
      <p v-if="error" class="negative" role="alert">{{ error }}</p>
      <div v-else-if="!data" class="state" role="status">Leyendo informes oficiales (puede tardar unos segundos)…</div>
      <template v-else>
        <p class="neutral">{{ data.note }}</p>
        <div v-if="!data.filings.length" class="state">No hay informes de {{ data.member }} en los dos últimos años.</div>
        <template v-else>
          <h3>Resumen por ticker · últimos {{ data.filings.length }} informes</h3>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Ticker</th><th>Activo</th><th class="num">Compras</th><th class="num">Ventas</th><th class="num">Importe mínimo</th><th>Última</th></tr>
              </thead>
              <tbody>
                <tr v-for="t in data.tickers" :key="t.ticker">
                  <td><b>{{ t.ticker }}</b></td>
                  <td>{{ t.asset }}</td>
                  <td class="num positive">{{ t.buys }}</td>
                  <td class="num negative">{{ t.sells }}</td>
                  <td class="num">{{ t.amount_min ? usd(t.amount_min) : '—' }}</td>
                  <td>{{ t.last }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>
    </section>
    <section class="panel box" v-for="f in data?.filings ?? []" :key="f.doc_id">
      <div class="section-head">
        <h2>{{ f.name }} · {{ f.district }} · presentado {{ f.filed }}</h2>
        <a class="link" :href="f.url" target="_blank" rel="noopener noreferrer">Informe oficial <ExternalLink :size="14" /></a>
      </div>
      <p v-if="!f.readable">No se pudo leer automáticamente (puede ser un documento escaneado). Consulta el PDF oficial.</p>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr><th>Fecha</th><th>Tipo</th><th>Activo</th><th>Titular</th><th class="num">Importe</th><th>Detalle</th></tr>
          </thead>
          <tbody>
            <tr v-for="(t, i) in f.transactions" :key="i">
              <td>{{ t.date }}</td>
              <td><span class="badge" :class="tone(t.type)">{{ t.type }}</span></td>
              <td>
                <b v-if="t.ticker">{{ t.ticker }}</b> {{ t.asset }}<br /><small class="hint">{{ kinds[t.kind] ?? t.kind }}</small>
              </td>
              <td>{{ t.owner }}</td>
              <td class="num">{{ range(t) }}</td>
              <td class="detail">{{ t.description }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <p class="hint">Fuente: {{ data?.source ?? 'Clerk of the U.S. House' }}. Información pública con fines de estudio; no es una recomendación.</p>
  </div>
</template>
<style scoped>
form input {
  flex: 1;
  min-width: 140px;
}
.detail {
  white-space: normal;
  min-width: 260px;
  color: var(--muted);
}
</style>
