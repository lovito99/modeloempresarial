import { createApp } from 'vue'
import '@fontsource-variable/inter/index.css'
import './style.css'
// The broker page must never mount the simulator or load its balances.
const page = /^\/iqoption\/?$/.test(location.pathname)
  ? import('./components/IQOptionPractice.vue')
  : import('./App.vue')
void page.then(({ default: component }) => createApp(component).mount('#app'))
