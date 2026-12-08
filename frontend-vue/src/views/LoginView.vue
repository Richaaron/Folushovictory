<script setup lang="ts">
import { defineAsyncComponent, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Lock, User, Loader2, AlertCircle, Eye, EyeOff, ShieldCheck, ArrowLeft } from 'lucide-vue-next'

import api from '../services/api'
import { useAuthStore } from '../stores/authStore'

// Loaded lazily so Babylon.js stays out of the main bundle.
const BabylonBackground = defineAsyncComponent(() => import('../components/common/BabylonBackground.vue'))

const router = useRouter()
const authStore = useAuthStore()

const username = ref('')
const password = ref('')
const passwordVisible = ref(false)
const loading = ref(false)
const error = ref('')
const needSignup = ref(false)

// Each account's role decides which dashboard it lands on after sign-in.
const roleDashboard: Record<string, string> = {
  ADMIN: '/admin',
  TEACHER: '/teacher',
  PARENT: '/parent',
  STUDENT: '/student'
}

const handleLogin = async () => {
  loading.value = true
  error.value = ''
  needSignup.value = false

  try {
    // No portal is sent — the backend identifies the account and its role.
    const response = await api.post('/api/auth/login', {
      username: username.value,
      password: password.value
    })

    authStore.setToken(response.data.token)
    authStore.setUser(response.data.user)

    const role = String(response.data.user?.role || '').toUpperCase()
    router.push(roleDashboard[role] || '/')
  } catch (err: any) {
    const serverCode = err.response?.data?.code
    error.value = err.response?.data?.error || err.response?.data?.message || 'Login failed. Please check your credentials.'
    needSignup.value = serverCode === 'NEED_SIGNUP'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="relative min-h-screen bg-transparent flex flex-col justify-center py-6 px-4 sm:px-6 lg:px-8 text-[#0F172A] antialiased">
    <BabylonBackground class="pointer-events-none absolute inset-0" variant="light" />

    <!-- Top Back Link -->
    <div class="relative z-10 mx-auto w-full max-w-md mb-4 flex items-center justify-between">
      <router-link to="/" class="inline-flex items-center gap-1.5 text-xs font-black text-[#0C4A6E] hover:text-amber-700 hover:underline transition-colors">
        <ArrowLeft class="w-4 h-4" />
        Return to Home
      </router-link>
      <span class="text-[11px] font-black uppercase tracking-wider text-amber-900 bg-amber-100/90 border border-amber-300 px-2.5 py-0.5 rounded-full">
        Secure Portal
      </span>
    </div>

    <!-- Login Container -->
    <div class="relative z-10 mx-auto w-full max-w-md">

      <!-- Main Login Card -->
      <div class="bg-white/95 backdrop-blur-md rounded-2xl border-2 border-[#BAE6FD] p-6 sm:p-8 shadow-xl">

        <!-- School Crest & Header (sits directly above the login fields) -->
        <div class="text-center mb-6">
          <div class="relative mx-auto mb-4 h-24 w-24 flex items-center justify-center">
            <!-- Animated glow + pulsing ring behind the crest -->
            <span class="logo-glow" aria-hidden="true"></span>
            <span class="logo-ring" aria-hidden="true"></span>
            <span class="logo-ring logo-ring--delay" aria-hidden="true"></span>

            <!-- Floating crest -->
            <div class="logo-float relative z-10 h-24 w-24 rounded-full bg-white p-2.5 border-2 border-amber-300 shadow-xl shadow-amber-900/10 flex items-center justify-center">
              <img src="/logo.png" alt="Folusho Victory Schools" class="h-full w-full object-contain" />
            </div>
          </div>

          <!-- School name -->
          <h1 class="text-lg sm:text-xl font-black tracking-wide text-[#0C4A6E]">
            FOLUSHO VICTORY SCHOOLS
          </h1>
          <p class="text-[11px] font-extrabold uppercase tracking-widest text-amber-700 mt-0.5">
            Academic Information &amp; Results Portal
          </p>

          <div class="inline-flex items-center gap-1.5 mt-3 mb-2 text-[11px] font-black uppercase tracking-wider text-sky-900 bg-sky-100 border border-sky-300 px-2.5 py-0.5 rounded-full">
            <ShieldCheck class="w-3.5 h-3.5" />
            Unified Sign In
          </div>

          <p class="text-xs sm:text-sm text-slate-700 font-extrabold mt-1">
            Sign in once — we'll take you to your dashboard.
          </p>
        </div>

        <!-- Error Message Alert -->
        <div
          v-if="error"
          class="mb-4 flex items-start gap-2.5 rounded-xl border-2 border-red-300 bg-red-50 p-3.5 text-xs font-bold text-red-900"
        >
          <AlertCircle class="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
          <span>{{ error }}</span>
        </div>

        <!-- Teacher Setup Prompt -->
        <div
          v-if="needSignup"
          class="mb-4 text-xs font-bold text-amber-900 bg-amber-50 border-2 border-amber-300 rounded-xl p-3"
        >
          Your teacher invitation code needs registration.
          <router-link to="/register/teacher" class="underline font-black text-amber-950 ml-1">
            Click here to complete registration
          </router-link>
        </div>

        <!-- Form -->
        <form @submit.prevent="handleLogin" class="space-y-4">

          <!-- Username / Email / Admission Number -->
          <div>
            <label class="block text-xs font-black uppercase tracking-wider text-[#0F172A] mb-1.5">
              Email, Username or Admission Number
            </label>
            <div class="relative">
              <div class="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                <User class="h-4 w-4" />
              </div>
              <input
                v-model="username"
                type="text"
                required
                autocomplete="username"
                class="w-full pl-10 pr-3 py-2.5 bg-white border-2 border-slate-300 rounded-xl text-base font-bold text-[#0F172A] focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/20 placeholder:text-slate-400 transition-all shadow-sm"
                placeholder="Enter your email, username or admission number"
              />
            </div>
          </div>

          <!-- Password / PIN -->
          <div>
            <div class="flex items-center justify-between mb-1.5">
              <label class="block text-xs font-black uppercase tracking-wider text-[#0F172A]">
                Password or 8-Digit PIN
              </label>
            </div>
            <div class="relative">
              <div class="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-500">
                <Lock class="h-4 w-4" />
              </div>
              <input
                v-model="password"
                :type="passwordVisible ? 'text' : 'password'"
                required
                autocomplete="current-password"
                class="w-full pl-10 pr-10 py-2.5 bg-white border-2 border-slate-300 rounded-xl text-base font-bold text-[#0F172A] focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-500/20 placeholder:text-slate-400 transition-all shadow-sm"
                placeholder="Enter your password or 8-digit PIN"
              />
              <button
                type="button"
                @click="passwordVisible = !passwordVisible"
                class="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-slate-900"
                tabindex="-1"
              >
                <Eye v-if="!passwordVisible" class="h-4 w-4" />
                <EyeOff v-else class="h-4 w-4" />
              </button>
            </div>
          </div>

          <!-- Sign In Submit Button -->
          <button
            type="submit"
            :disabled="loading"
            :aria-busy="loading"
            class="group relative mt-2 flex w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-[#1E3A8A] px-4 py-3 text-sm font-black text-white shadow-md transition-[background-color,box-shadow,transform] duration-300 ease-out hover:-translate-y-0.5 hover:bg-[#172554] hover:shadow-xl focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-300/70 active:translate-y-0 active:scale-[0.98] disabled:translate-y-0 disabled:scale-100 disabled:cursor-wait disabled:shadow-md motion-reduce:transition-none"
            :class="loading ? 'opacity-70 cursor-not-allowed' : ''"
          >
            <span
              aria-hidden="true"
              class="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/20 transition-transform duration-700 ease-out group-hover:translate-x-[420%] motion-reduce:transition-none"
            />
            <Loader2 v-if="loading" class="relative h-4 w-4 animate-spin text-white" />
            <span v-else class="relative text-white">Sign In</span>
          </button>
        </form>

        <!-- Help Link -->
        <div class="mt-5 pt-4 border-t border-slate-200 text-center">
          <router-link
            to="/forgot-password"
            class="text-xs font-black text-sky-800 hover:text-amber-700 hover:underline transition-colors"
          >
            Forgot your password or PIN? Need help signing in?
          </router-link>
        </div>

      </div>

      <!-- Security Notice -->
      <div class="mt-4 text-center">
        <p class="text-xs font-bold text-slate-800">
          Folusho Victory Schools • Official Academic System
        </p>
      </div>

    </div>
  </div>
</template>

<style scoped>
/* Floating crest */
.logo-float {
  animation: logo-float 3.5s ease-in-out infinite;
}

/* Soft glowing halo behind the crest */
.logo-glow {
  position: absolute;
  inset: 0;
  border-radius: 9999px;
  background: radial-gradient(circle, rgba(56, 189, 248, 0.55), rgba(251, 191, 36, 0.35) 55%, transparent 72%);
  filter: blur(14px);
  animation: logo-glow 3s ease-in-out infinite;
}

/* Expanding pulse rings */
.logo-ring {
  position: absolute;
  inset: 0;
  border-radius: 9999px;
  border: 2px solid rgba(30, 58, 138, 0.4);
  animation: logo-ring 2.4s ease-out infinite;
}
.logo-ring--delay {
  animation-delay: 1.2s;
}

@keyframes logo-float {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-6px); }
}

@keyframes logo-glow {
  0%, 100% { opacity: 0.45; transform: scale(1); }
  50% { opacity: 0.9; transform: scale(1.15); }
}

@keyframes logo-ring {
  0% { transform: scale(1); opacity: 0.6; }
  100% { transform: scale(1.7); opacity: 0; }
}

@media (prefers-reduced-motion: reduce) {
  .logo-float,
  .logo-glow,
  .logo-ring {
    animation: none;
  }
}
</style>
