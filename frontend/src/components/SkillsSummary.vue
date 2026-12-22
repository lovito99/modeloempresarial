<script setup lang="ts">
import { computed } from 'vue'
import { Newspaper, ScanSearch, Timer, Sigma, BellRing, Landmark, ArrowRight, ExternalLink } from 'lucide-vue-next'
import {
  ago,
  countdown,
  direction,
  price,
  timeLabel,
  type Analysis,
  type Market,
  type ScanRow,
  type State,
  type Study,
} from '../data'
import { useRemote } from './skills/remote'
type Feed = { items: { title: string; source: string; link: string; published: number; tone: number }[]; summary: { up: number; down: number; neutral: number } }
type Tracker = { filings: { doc_id: string; filed: string; url: string; transactions: { ticker: string | null; asset: string; type: string; date: string }[] }[] }
const props = defineProps<{ state: State; market: Market; analysis?: Analysis; time: number }>()
const emit = defineEmits<{ open: [Market]; skill: [number]; go: [string] }>()
const minute = computed(() => Math.floor(props.time / 60))
const query = (extra: Record<string, string> = {}) =>
  new URLSearchParams({ symbol: props.market.symbol, ...extra }).toString()

const news = useRemote<Feed>(() => 'news?' + query(), [minute])
const scan = useRemote<ScanRow[]>(() => 'scan', [minute])
const study = useRemote<Study>(() => 'econometrics?' + query({ period: String(props.market.period), horizon: '5' }), [
  () => Math.floor(props.time / (props.market.period * 60)),
])
const congress = useRemote<Tracker>(() => 'congress?member=Pelosi')

const row = computed(() =>
  scan.data.value?.find((r) => r.symbol === props.market.symbol && r.period === props.market.period),
)
const top = computed(() =>
  [...(scan.data.value ?? [])].sort((a, b) => Math.abs(b.score) - Math.abs(a.score)).slice(0, 3),
)
const step = computed(() => props.market.period * 60)
const left = computed(() => step.value - (props.time % step.value))
const agree = computed(() => {
  const a = props.analysis,
    r = row.value
  if (!a || !r || a.side === 'HOLD') return null
  return Math.sign(r.score) === (a.side === 'BUY' ? 1 : -1)
})
const filters = computed(() => props.state.settings.filters)
const active = computed(() => props.state.alerts.filter((a) => !a.triggered_at))
const lastFired = computed(() => props.state.alerts.find((a) => a.triggered_at))
const latest = computed(() => congress.data.value?.filings[0])
const tone = (n: number) => (n > 0 ? 'positive' : n < 0 ? 'negative' : 'neutral')
const safe = (url: string) => (/^https?:\/\//.test(url) ? url : undefined)
</script>
<template>
  <section class="summary">
    <div class="section-head">
      <h2>Skills en vivo · {{ market.symbol }} · {{ timeLabel(market.period) }}</h2>
      <button class="link" @click="emit('go', 'Skills')">Todos los skills <ArrowRight :size="16" /></button>
    </div>
    <div class="cards">
      <article class="panel card news">
        <header>
          <h3><Newspaper :size="17" />Últimas noticias <span class="badge real">real</span></h3>
          <button class="link" @click="emit('skill', 1)">Abrir</button>
        </header>
        <p v-if="news.error.value" class="negative">{{ news.error.value }}</p>
        <p v-else-if="!news.data.value" class="hint">Buscando titulares…</p>
        <template v-else>
          <div class="tags">
            <span class="badge positive">{{ news.data.value.summary.up }} alcistas</span>
            <span class="badge negative">{{ news.data.value.summary.down }} bajistas</span>
            <span class="badge neutral">{{ news.data.value.summary.neutral }} neutras</span>
          </div>
          <ul>
            <li v-for="item in news.data.value.items.slice(0, 5)" :key="item.link">
              <i :class="tone(item.tone)" />
              <a :href="safe(item.link)" target="_blank" rel="noopener noreferrer">{{ item.title }}</a>
              <small>{{ item.source }} · hace {{ ago(item.published) }}</small>
            </li>
          </ul>
          <p class="hint">Contexto real del par. No decide operaciones: los precios del simulador son sintéticos.</p>
        </template>
      </article>

      <article class="panel card">
        <header>
          <h3><ScanSearch :size="17" />Chart Scanner</h3>
          <button class="link" @click="emit('skill', 0)">Abrir</button>
        </header>
        <p v-if="!row" class="hint">Escaneando…</p>
        <template v-else>
          <div class="big" :class="tone(row.score >= 20 ? 1 : row.score <= -20 ? -1 : 0)">
            {{ row.score }} <span>{{ row.label }}</span>
          </div>
          <div class="line">RSI {{ row.rsi.toFixed(0) }} · ADX {{ row.adx.toFixed(0) }}</div>
          <div class="tags"><span v-for="f in row.flags" :key="f" class="badge neutral">{{ f }}</span></div>
          <h4>Mayores oportunidades</h4>
          <button
            v-for="r in top"
            :key="r.symbol + r.period"
            class="opportunity"
            @click="emit('open', { symbol: r.symbol, period: r.period })"
          >
            <span>{{ r.symbol }} · {{ timeLabel(r.period) }}</span><b :class="tone(r.score)">{{ r.score }}</b>
          </button>
        </template>
      </article>

      <article class="panel card">
        <header>
          <h3><Timer :size="17" />Entry Timer</h3>
          <button class="link" @click="emit('skill', 2)">Abrir</button>
        </header>
        <div class="big">{{ countdown(left) }} <span>al cierre</span></div>
        <div class="line" v-if="analysis">
          IA: <b>{{ direction(analysis.side) }} · {{ analysis.confidence.toFixed(1) }}%</b>
        </div>
        <div class="line" v-if="agree !== null">
          Escáner
          <b :class="agree ? 'positive' : 'negative'">{{ agree ? 'confirma la señal' : 'contradice la señal' }}</b>
        </div>
        <div class="line" v-else-if="analysis">Sin dirección: el bot espera.</div>
        <div class="line">
          Filtros del bot:
          <b>{{
            filters?.scanner || filters?.rsi
              ? [filters.scanner && 'escáner', filters.rsi && 'RSI'].filter(Boolean).join(' + ')
              : 'desactivados'
          }}</b>
        </div>
      </article>

      <article class="panel card">
        <header>
          <h3><Sigma :size="17" />Econometría</h3>
          <button class="link" @click="emit('go', 'Econometría')">Abrir</button>
        </header>
        <p v-if="study.error.value" class="negative">{{ study.error.value }}</p>
        <p v-else-if="!study.data.value" class="hint">Estimando ARIMA-GARCH…</p>
        <template v-else>
          <div class="big" :class="study.data.value.direction === 'ALCISTA' ? 'positive' : study.data.value.direction === 'BAJISTA' ? 'negative' : 'neutral'">
            {{ study.data.value.direction }}
          </div>
          <div class="line">
            5 velas: <b>{{ (study.data.value.horizon_return * 100).toFixed(4) }}%</b> · P(subida)
            <b>{{ (study.data.value.forecast.at(-1)!.up_probability * 100).toFixed(1) }}%</b>
          </div>
          <div class="line">
            Rango 95%: {{ price(study.data.value.forecast.at(-1)!.lower) }} – {{ price(study.data.value.forecast.at(-1)!.upper) }}
          </div>
        </template>
      </article>

      <article class="panel card">
        <header>
          <h3><BellRing :size="17" />Price Alerts</h3>
          <button class="link" @click="emit('skill', 8)">Abrir</button>
        </header>
        <div class="big">{{ active.length }} <span>activas</span></div>
        <div class="line" v-for="a in active.slice(0, 3)" :key="a.id">
          {{ a.symbol }} {{ a.condition === 'above' ? '≥' : '≤' }} {{ price(a.price) }}
        </div>
        <div class="line" v-if="lastFired">
          Última disparada: <b class="positive">{{ lastFired.symbol }} {{ price(lastFired.triggered_price!) }}</b>
        </div>
      </article>

      <article class="panel card">
        <header>
          <h3><Landmark :size="17" />Pelosi Tracker <span class="badge real">real</span></h3>
          <button class="link" @click="emit('skill', 10)">Abrir</button>
        </header>
        <p v-if="congress.error.value" class="negative">{{ congress.error.value }}</p>
        <p v-else-if="!congress.data.value" class="hint">Leyendo informes oficiales…</p>
        <template v-else-if="latest">
          <div class="line">
            Último informe: <b>{{ latest.filed }}</b>
            <a class="link" :href="latest.url" target="_blank" rel="noopener noreferrer"><ExternalLink :size="13" /></a>
          </div>
          <div class="line" v-for="(t, i) in latest.transactions.slice(0, 3)" :key="i">
            <span class="badge" :class="t.type === 'Compra' ? 'positive' : 'negative'">{{ t.type }}</span>
            {{ t.ticker ?? t.asset }} · {{ t.date }}
          </div>
          <small class="hint">Declaradas hasta 45 días después de la operación.</small>
        </template>
        <p v-else class="hint">Sin informes recientes.</p>
      </article>
    </div>
  </section>
</template>
<style scoped>
.summary h2 {
  font-size: 16px;
}
.cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--gap);
  margin-top: 12px;
}
.card {
  padding: 18px;
  min-width: 0;
}
.card.news {
  grid-row: span 2;
}
header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}
h3 {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 14px;
}
h4 {
  font-size: 12px;
  color: var(--muted);
  margin: 14px 0 4px;
}
.real {
  font-size: 10px;
  text-transform: uppercase;
  color: #9a6700;
  background: #fff6db;
}
.big {
  font-size: 26px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.big span {
  font-size: 13px;
  font-weight: 550;
  color: var(--muted);
}
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 6px 0;
  color: var(--muted);
}
.line b {
  color: var(--ink);
}
.line b.positive,
.big.positive {
  color: #16a34a;
}
.line b.negative,
.big.negative {
  color: #e5484d;
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin: 6px 0;
}
ul {
  list-style: none;
  padding: 0;
  margin: 8px 0;
}
li {
  position: relative;
  padding: 9px 0 9px 14px;
  border-bottom: 1px solid var(--line);
}
li i {
  position: absolute;
  left: 0;
  top: 15px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #c3ccd8;
}
li i.positive {
  background: #16a34a;
}
li i.negative {
  background: #e5484d;
}
li a {
  color: var(--ink);
  font-weight: 550;
  line-height: 1.4;
  text-decoration: none;
  display: block;
}
li a:hover {
  color: var(--blue);
}
li small {
  color: var(--muted);
}
.opportunity {
  display: flex;
  justify-content: space-between;
  width: 100%;
  padding: 7px 0;
  border-bottom: 1px solid var(--line);
}
.opportunity:hover {
  color: var(--blue);
}
p {
  margin: 8px 0;
  line-height: 1.5;
}
@media (max-width: 1100px) {
  .cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 700px) {
  .cards {
    grid-template-columns: minmax(0, 1fr);
  }
  .card.news {
    grid-row: auto;
  }
}
</style>
