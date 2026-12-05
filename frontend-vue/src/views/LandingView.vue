<script setup lang="ts">
import { useRouter } from 'vue-router'
import {
  ArrowRight,
  Award,
  CheckCircle2,
  BarChart3,
  CalendarCheck,
  ShieldCheck
} from 'lucide-vue-next'

const router = useRouter()

const enterPortal = () => {
  router.push({ name: 'login' })
}

const features = [
  {
    icon: Award,
    title: 'Terminal Result Reports',
    description: 'Comprehensive report cards with continuous assessment breakdown and position rankings.',
    badge: 'Assessment'
  },
  {
    icon: BarChart3,
    title: 'Master Broadsheets',
    description: 'Instant class-wide broadsheets with cumulative averages and statistical distributions.',
    badge: 'Analytics'
  },
  {
    icon: CalendarCheck,
    title: 'Holistic Domains',
    description: 'Track affective domains, psychomotor traits, attendance, and form teacher remarks.',
    badge: 'Pastoral'
  },
  {
    icon: CheckCircle2,
    title: 'Secure Role-Based Access',
    description: 'One secure sign-in for administrators, teachers, parents and students — each routed to their own dashboard.',
    badge: 'Security'
  }
]
</script>

<template>
  <div class="min-h-screen bg-transparent flex flex-col text-[#0F172A] antialiased">

    <!-- ═══════ HEADER ═══════ -->
    <header class="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b-2 border-b-[#BAE6FD] shadow-sm">
      <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-3">

        <!-- School Brand Identity -->
        <div class="flex items-center gap-3 min-w-0">
          <div class="h-11 w-11 sm:h-12 sm:w-12 rounded-xl bg-white p-1 border-2 border-amber-300 shadow-sm flex items-center justify-center shrink-0">
            <img src="/logo.png" alt="Folusho Victory Schools" class="h-full w-full object-contain" />
          </div>
          <div class="min-w-0">
            <span class="text-xs sm:text-base font-black tracking-wide text-[#0C4A6E] block leading-tight truncate">
              FOLUSHO VICTORY SCHOOLS
            </span>
            <span class="text-[11px] sm:text-xs text-amber-800 font-extrabold block truncate">
              Academic Information &amp; Results Portal
            </span>
          </div>
        </div>

        <!-- Enter Portal -->
        <div class="flex items-center gap-2 shrink-0">
          <button
            @click="enterPortal"
            class="px-4 sm:px-5 py-2.5 rounded-xl text-xs sm:text-sm font-black text-white bg-gradient-to-r from-sky-600 to-sky-700 hover:from-sky-700 hover:to-sky-800 transition-all shadow-md active:scale-95"
          >
            Enter Portal
          </button>
        </div>
      </div>
    </header>

    <!-- ═══════ MAIN CONTENT ═══════ -->
    <main class="flex-grow">

      <!-- HERO / OVERVIEW -->
      <section class="py-10 sm:py-16 lg:py-20">
        <div class="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 text-center">

          <div class="inline-flex items-center gap-2 rounded-full border border-amber-400 bg-white/95 px-4 py-1.5 shadow-sm">
            <span class="h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
            <span class="text-xs font-black text-amber-900">
              2025/2026 Academic Session • Active
            </span>
          </div>

          <h1 class="mt-5 text-3xl sm:text-5xl lg:text-6xl font-black text-[#0C4A6E] tracking-tight leading-tight">
            Inspiring Academic <span class="text-amber-600">Excellence</span> &amp; Holistic Growth.
          </h1>

          <p class="mt-5 text-base sm:text-lg font-bold text-slate-800 leading-relaxed max-w-2xl mx-auto">
            Welcome to Folusho Victory Schools' unified academic information system — one secure platform for
            assessment, broadsheets, terminal reports and student records, serving Pre-Nursery, Nursery, Primary
            and Secondary.
          </p>

          <!-- Enter Portal CTA -->
          <div class="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              @click="enterPortal"
              class="group inline-flex items-center justify-center gap-2 rounded-2xl px-8 py-4 text-sm sm:text-base font-black text-white bg-gradient-to-r from-[#1E3A8A] to-sky-700 hover:from-[#172554] hover:to-sky-800 shadow-lg shadow-sky-900/20 transition-all active:scale-95"
            >
              <ShieldCheck class="w-5 h-5" />
              Enter Portal
              <ArrowRight class="w-5 h-5 transition-transform group-hover:translate-x-1" />
            </button>
          </div>

          <!-- Stat Counters -->
          <div class="mt-10 grid grid-cols-3 gap-3 sm:gap-4 max-w-2xl mx-auto">
            <div class="bg-white/95 p-4 rounded-2xl border-2 border-[#BAE6FD] shadow-md text-center">
              <div class="text-2xl sm:text-3xl font-black text-sky-700">350+</div>
              <div class="text-xs text-slate-800 font-extrabold mt-0.5">Students</div>
            </div>
            <div class="bg-white/95 p-4 rounded-2xl border-2 border-[#BAE6FD] shadow-md text-center">
              <div class="text-2xl sm:text-3xl font-black text-emerald-700">14+</div>
              <div class="text-xs text-slate-800 font-extrabold mt-0.5">Classes</div>
            </div>
            <div class="bg-white/95 p-4 rounded-2xl border-2 border-amber-300 shadow-md text-center">
              <div class="text-2xl sm:text-3xl font-black text-amber-600">100%</div>
              <div class="text-xs text-slate-800 font-extrabold mt-0.5">Verified</div>
            </div>
          </div>

        </div>
      </section>

      <!-- ═══════ SYSTEM OVERVIEW ═══════ -->
      <section class="py-12 sm:py-16 bg-white/90 backdrop-blur-md border-y-2 border-[#BAE6FD]">
        <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div class="text-center max-w-2xl mx-auto mb-10 sm:mb-14">
            <h2 class="text-2xl sm:text-4xl font-black text-[#0C4A6E]">
              System Overview
            </h2>
            <p class="mt-2.5 text-sm sm:text-base font-bold text-slate-700">
              Every assessment score, broadsheet calculation, and terminal grade is processed with institutional accuracy.
            </p>
          </div>

          <div class="grid gap-5 sm:gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            <div
              v-for="(feature, idx) in features"
              :key="idx"
              class="p-5 sm:p-6 rounded-2xl bg-white border-2 border-[#BAE6FD] hover:border-amber-400 shadow-md space-y-3 transition-all"
            >
              <div class="h-11 w-11 rounded-xl bg-sky-100 border border-sky-300 shadow-sm flex items-center justify-center text-sky-700">
                <component :is="feature.icon" class="h-6 w-6" />
              </div>
              <h3 class="text-base font-black text-[#0F172A]">
                {{ feature.title }}
              </h3>
              <p class="text-xs sm:text-sm font-bold text-slate-700 leading-relaxed">
                {{ feature.description }}
              </p>
            </div>
          </div>

          <!-- Bottom CTA -->
          <div class="mt-12 text-center">
            <button
              @click="enterPortal"
              class="group inline-flex items-center justify-center gap-2 rounded-2xl px-8 py-4 text-sm font-black text-white bg-gradient-to-r from-[#1E3A8A] to-sky-700 hover:from-[#172554] hover:to-sky-800 shadow-lg shadow-sky-900/20 transition-all active:scale-95"
            >
              <ShieldCheck class="w-4 h-4" />
              Enter Portal
              <ArrowRight class="w-4 h-4 transition-transform group-hover:translate-x-1" />
            </button>
            <p class="mt-3 text-xs font-bold text-slate-700">
              Administrators, teachers, parents and students sign in through one secure portal.
            </p>
          </div>
        </div>
      </section>

    </main>

    <!-- ═══════ FOOTER ═══════ -->
    <footer class="bg-white/90 backdrop-blur-md border-t-2 border-[#BAE6FD] py-6 sm:py-8">
      <div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs font-bold text-slate-700">
        <div class="flex items-center gap-2">
          <img src="/logo.png" alt="Logo" class="h-7 w-7 object-contain" />
          <span class="font-black text-[#0C4A6E]">Folusho Victory Schools</span>
          <span>• Session 2025/2026</span>
        </div>
        <div class="flex items-center gap-3 font-extrabold text-amber-800">
          <span>Integrity</span>
          <span>•</span>
          <span>Discipline</span>
          <span>•</span>
          <span>Excellence</span>
        </div>
      </div>
    </footer>

  </div>
</template>
