import { ref } from 'vue'

const STORAGE_KEY = 'fvs-theme'

// Module-level singleton so every component shares the same state.
const isDark = ref(false)

const applyTheme = (dark: boolean) => {
  isDark.value = dark
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
}

export const initTheme = () => {
  let stored: string | null = null
  try {
    stored = localStorage.getItem(STORAGE_KEY)
  } catch {
    stored = null
  }
  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  applyTheme(stored ? stored === 'dark' : prefersDark)
}

export const toggleTheme = () => {
  const next = !isDark.value
  applyTheme(next)
  try {
    localStorage.setItem(STORAGE_KEY, next ? 'dark' : 'light')
  } catch {
    /* ignore storage errors */
  }
}

export const useTheme = () => ({ isDark, toggleTheme })
