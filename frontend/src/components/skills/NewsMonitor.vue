<script setup lang="ts">
defineOptions({ inheritAttrs: false })
import { ref, computed } from 'vue'
import { Newspaper, RefreshCw, ExternalLink } from 'lucide-vue-next'
import { symbols, ago } from '../../data'
import { useRemote } from './remote'
type Item = { title: string; source: string; link: string; published: number; tone: number }
type Feed = { source: string; items: Item[]; summary: { up: number; down: number; neutral: number } }
const props = defineProps<{ symbol: string }>()
const pair = props.symbol.replace(/^frx([A-Z]{3})([A-Z]{3})$/, '$1/$2')
const symbol = ref(symbols.includes(pair) ? pair : symbols[0]),
  language = ref('es')
const { data, error, busy, load } = useRemote<Feed>(
  () => 'news?' + new URLSearchParams({ symbol: symbol.value, language: language.value }),
)
const tones = { 1: ['positive', 'Alcista'], '-1': ['negative', 'Bajista'], 0: ['neutral', 'Neutral'] } as const
const balance = computed(() => {
  const s = data.value?.summary
  return s ? s.up - s.down : 0
})
// Only http(s) links from the feed are rendered as links.
const safe = (url: string) => (/^https?:\/\//.test(url) ? url : undefined)
</script>
<template>
  <section class="panel box">
    <div class="section-head">
      <h2><Newspaper :size="20" class="blue-text" />News Monitor</h2>
      <button class="icon" aria-label="Actualizar" :disabled="busy" @click="load"><RefreshCw :size="18" /></button>
    </div>
    <p>
      Titulares reales de los últimos 7 días desde Google Noticias. El tono se estima con palabras
      clave (sube, cae, se fortalece…) respecto al par elegido; es orientativo.
    </p>
    <p v-if="!symbols.includes(pair)" class="hint">Esta fuente solo cubre los pares del selector. Elige qué noticias consultar.</p>
    <div class="fields">
      <label
        >Par<select v-model="symbol">
          <option v-for="s in symbols" :key="s">{{ s }}</option>
        </select></label
      >
      <label
        >Idioma<select v-model="language">
          <option value="es">Español</option>
          <option value="en">Inglés</option>
        </select></label
      >
    </div>
    <p v-if="error" class="negative" role="alert">{{ error }}</p>
    <div v-else-if="!data" class="state" role="status">Consultando noticias…</div>
    <template v-else>
      <div class="actions">
        <span class="badge positive">{{ data.summary.up }} alcistas</span>
        <span class="badge negative">{{ data.summary.down }} bajistas</span>
        <span class="badge neutral">{{ data.summary.neutral }} sin tono claro</span>
        <span
          >Balance
          <b :class="balance > 0 ? 'positive' : balance < 0 ? 'negative' : ''">{{
            balance > 0 ? '+' + balance : balance
          }}</b></span
        >
      </div>
      <p v-if="!data.items.length">No hay titulares recientes para {{ symbol }}.</p>
      <ul class="news">
        <li v-for="item in data.items" :key="item.link">
          <span class="badge" :class="tones[item.tone as 1 | -1 | 0][0]">{{ tones[item.tone as 1 | -1 | 0][1] }}</span>
          <div>
            <a :href="safe(item.link)" target="_blank" rel="noopener noreferrer"
              >{{ item.title }} <ExternalLink :size="13"
            /></a>
            <small>{{ item.source || 'Fuente sin nombre' }} · hace {{ ago(item.published) }}</small>
          </div>
        </li>
      </ul>
      <p class="hint">Fuente: {{ data.source }}. Los enlaces abren el medio original.</p>
    </template>
  </section>
</template>
<style scoped>
.news {
  list-style: none;
  padding: 0;
  margin: 16px 0 0;
}
.news li {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
}
.news .badge {
  flex: none;
  min-width: 70px;
  justify-content: center;
}
.news a {
  color: var(--ink);
  font-weight: 550;
  line-height: 1.45;
  text-decoration: none;
}
.news a:hover {
  color: var(--blue);
}
.news small {
  display: block;
  color: var(--muted);
  margin-top: 4px;
}
</style>
