<script setup lang="ts">
import { useRegisterSW } from 'virtual:pwa-register/vue'

const { needRefresh, offlineReady, updateServiceWorker } = useRegisterSW({
  onRegisteredSW(_swScriptUrl, registration) {
    if (!registration) return
    // Poll for a new deployment while the app stays open…
    setInterval(() => {
      if (!registration.installing && navigator.onLine) registration.update()
    }, 60 * 60 * 1000)
    // …and re-check whenever the app regains focus (common on mobile).
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) registration.update()
    })
  },
})

function dismiss() {
  offlineReady.value = false
  needRefresh.value = false
}

function refresh() {
  updateServiceWorker(true)
}
</script>

<template>
  <transition name="pwa-fade">
    <div v-if="needRefresh || offlineReady" class="pwa-prompt" role="status" aria-live="polite">
      <div class="pwa-prompt__body">
        <p class="pwa-prompt__title">
          {{ needRefresh ? 'A new version is available' : 'Ready to work offline' }}
        </p>
        <p class="pwa-prompt__text">
          {{
            needRefresh
              ? 'Refresh to load the latest updates.'
              : 'The app will now load faster and work without a connection.'
          }}
        </p>
      </div>
      <div class="pwa-prompt__actions">
        <button v-if="needRefresh" type="button" class="pwa-prompt__btn" @click="refresh">
          Refresh
        </button>
        <button type="button" class="pwa-prompt__close" aria-label="Dismiss" @click="dismiss">
          ✕
        </button>
      </div>
    </div>
  </transition>
</template>

<style scoped>
.pwa-prompt {
  position: fixed;
  z-index: 9999;
  left: 50%;
  bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  width: min(92vw, 26rem);
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0.9rem 1rem;
  border-radius: 1rem;
  background: #0f172a;
  color: #f8fafc;
  border: 1px solid rgba(251, 191, 36, 0.35);
  box-shadow: 0 20px 45px -20px rgba(15, 23, 42, 0.9);
}

.pwa-prompt__body {
  flex: 1 1 auto;
  min-width: 0;
}

.pwa-prompt__title {
  margin: 0;
  font-weight: 700;
  font-size: 0.9rem;
}

.pwa-prompt__text {
  margin: 0.15rem 0 0;
  font-size: 0.78rem;
  color: #cbd5e1;
}

.pwa-prompt__actions {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex: 0 0 auto;
}

.pwa-prompt__btn {
  border: 0;
  cursor: pointer;
  white-space: nowrap;
  background: #fbbf24;
  color: #0f172a;
  font-weight: 700;
  font-size: 0.8rem;
  padding: 0.5rem 0.85rem;
  border-radius: 0.65rem;
}

.pwa-prompt__btn:hover {
  background: #f59e0b;
}

.pwa-prompt__close {
  border: 0;
  cursor: pointer;
  background: transparent;
  color: #94a3b8;
  font-size: 0.9rem;
  line-height: 1;
  padding: 0.25rem;
}

.pwa-fade-enter-active,
.pwa-fade-leave-active {
  transition: opacity 0.25s ease, transform 0.25s ease;
}

.pwa-fade-enter-from,
.pwa-fade-leave-to {
  opacity: 0;
  transform: translate(-50%, 12px);
}

@media (prefers-reduced-motion: reduce) {
  .pwa-fade-enter-active,
  .pwa-fade-leave-active {
    transition: none;
  }
}
</style>
