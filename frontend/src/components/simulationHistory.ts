import { shallowRef, ref, watch } from 'vue'
import { api } from '../data'

type Metric = {
  name: string
  wins: number
  trades: number
  net: number
  MAE: number
  MSE: number
  RMSE: number
  R2: number
}
export type Run = {
  symbol: string
  period: number
  scenario: number | null
  test_ts: number | null
  change_pct: number | null
  id: number
  created: string
  symbols: string[]
  stake: number
  payout: number
  first_ts: number
  last_ts: number
  training: number
  tested: number
  skipped: number
  metrics: Metric[]
}

export function useSimulationHistory(account: () => string | undefined) {
  const history = shallowRef<Run[]>([])
  const loading = ref(false)
  const error = ref('')
  let request = 0
  async function reload() {
    const current = ++request
    error.value = ''
    loading.value = !!account()
    if (!loading.value) return
    try {
      const results = await api<Run[]>('deriv/simulations')
      if (request === current) history.value = results
    } catch (e) {
      if (request === current) error.value = (e as Error).message
    } finally {
      if (request === current) loading.value = false
    }
  }
  watch(account, () => {
    history.value = []
    void reload()
  }, { immediate: true })
  return { history, loading, error, reload }
}
