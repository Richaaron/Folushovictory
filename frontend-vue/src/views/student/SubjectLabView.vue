<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { AlertCircle, Loader2, Boxes, GraduationCap } from 'lucide-vue-next'
import api from '../../services/api'

// Lazily loaded so Babylon.js only ships when this lab page is opened.
const SubjectLab = defineAsyncComponent(() => import('../../components/learning/SubjectLab.vue'))

type Subject = { id: string; name: string; level?: string }

const route = useRoute()
const subjects = ref<Subject[]>([])
const selectedId = ref('')
const loading = ref(true)
const error = ref('')

const selected = computed(() => subjects.value.find((s) => s.id === selectedId.value) || subjects.value[0] || null)

const load = async () => {
  loading.value = true
  error.value = ''
  try {
    const { data } = await api.get('/api/student/dashboard')
    subjects.value = (data.subjects || []).map((s: any) => ({ id: s.id, name: s.name, level: s.level }))
    const requested = String(route.query.subject || '')
    const match = subjects.value.find((s) => s.id === requested)
    selectedId.value = match?.id || subjects.value[0]?.id || ''
  } catch (err: any) {
    error.value = err.response?.data?.error || 'Unable to load your subjects.'
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-6 pb-12">
    <header class="rounded-2xl border-2 border-[#BAE6FD] bg-white p-6 shadow-sm sm:p-8">
      <div class="flex items-center gap-4">
        <div class="flex h-12 w-12 items-center justify-center rounded-xl border border-sky-200 bg-sky-100 text-sky-800">
          <Boxes class="h-6 w-6 text-sky-800" />
        </div>
        <div>
          <h1 class="text-2xl font-black text-[#0C4A6E]">3D Subject Lab</h1>
          <p class="mt-1 text-xs font-semibold text-slate-600 sm:text-sm">
            Pick a subject and explore a model you can rotate, resize and measure.
          </p>
        </div>
      </div>
    </header>

    <div v-if="error" role="alert" class="flex items-center gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-sm font-bold text-red-900">
      <AlertCircle class="h-5 w-5 shrink-0 text-red-700" />
      <span>{{ error }}</span>
    </div>

    <div v-if="loading" class="flex items-center justify-center py-16">
      <Loader2 class="h-9 w-9 animate-spin text-sky-800" />
    </div>

    <template v-else-if="subjects.length">
      <section class="rounded-2xl border-2 border-[#BAE6FD] bg-white p-5 shadow-sm sm:p-7">
        <div class="mb-4 flex items-center gap-2 border-b border-sky-100 pb-3">
          <GraduationCap class="h-5 w-5 text-sky-800" />
          <h2 class="text-sm font-black uppercase tracking-wider text-[#0C4A6E]">Choose a subject</h2>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="subject in subjects"
            :key="subject.id"
            type="button"
            class="rounded-xl border-2 px-3.5 py-2 text-xs font-black transition"
            :class="selected?.id === subject.id ? 'border-sky-600 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-sky-400'"
            @click="selectedId = subject.id"
          >
            {{ subject.name }}
          </button>
        </div>
      </section>

      <SubjectLab
        v-if="selected"
        :key="selected.id"
        :subject-name="selected.name"
        :level="selected.level"
        :height="440"
      />
    </template>

    <p v-else class="rounded-2xl border-2 border-dashed border-sky-300 bg-sky-50/40 p-10 text-center text-sm font-semibold text-slate-600">
      No subjects have been configured for your class yet.
    </p>
  </div>
</template>
