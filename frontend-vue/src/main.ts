import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './style.css'
import { registerSW } from 'virtual:pwa-register'
import { initTheme } from './composables/useTheme'

// Apply the saved (or system) colour scheme before the app renders.
initTheme()

if ('serviceWorker' in navigator && import.meta.env.DEV) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister()
    }
  })
}

registerSW({
  immediate: true,
  onNeedRefresh() {
    window.location.reload()
  },
  onOfflineReady() {
    // App is ready to work offline
  },
})

const app = createApp(App)

app.use(createPinia())
app.use(router)

app.mount('#app')
