import { ref, watch, type WatchSource } from 'vue'
import { api } from '../../data'

/** Loads `path()` now and whenever a source changes; keeps only the newest answer. */
export function useRemote<T>(path: () => string | null, sources: WatchSource[] = []) {
  const data = ref<T>(),
    error = ref(''),
    busy = ref(false)
  let seq = 0
  async function load() {
    const target = path()
    if (!target) return
    const id = ++seq
    busy.value = true
    error.value = ''
    try {
      const value = await api<T>(target)
      if (id === seq) data.value = value
    } catch (e) {
      if (id === seq) {
        data.value = undefined
        error.value = (e as Error).message
      }
    } finally {
      if (id === seq) busy.value = false
    }
  }
  watch([path, ...sources], load, { immediate: true })
  return { data, error, busy, load }
}
