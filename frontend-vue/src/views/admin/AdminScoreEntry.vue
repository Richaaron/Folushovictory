<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import { Loader2, BookOpen, ArrowRight, AlertCircle, ClipboardList, Users } from 'lucide-vue-next'
import api from '../../services/api'

const router = useRouter()

const classes = ref<any[]>([])
const loadingClasses = ref(true)
const error = ref('')

const selectedClassId = ref('')
const subjects = ref<any[]>([])
const loadingSubjects = ref(false)

const selectedClass = computed(
  () => classes.value.find((c) => c.id === selectedClassId.value) || null
)

const fetchClasses = async () => {
  loadingClasses.value = true
  error.value = ''
  try {
    const { data } = await api.get('/api/admin/classes')
    classes.value = data.classes || []
  } catch (err: any) {
    error.value = err.response?.data?.error || 'Failed to load classes.'
  } finally {
    loadingClasses.value = false
  }
}

const fetchSubjects = async () => {
  subjects.value = []
  if (!selectedClassId.value) return
  loadingSubjects.value = true
  error.value = ''
  try {
    // The broadsheet subjects list is the authoritative set offered by the
    // class and is available to admins, so reuse it for the picker.
    const { data } = await api.get(`/api/results/class/${selectedClassId.value}/broadsheet`, {
      params: { scope: 'score-entry' }
    })
    subjects.value = data.subjects || []
  } catch (err: any) {
    error.value = err.response?.data?.error || 'Failed to load subjects for this class.'
  } finally {
    loadingSubjects.value = false
  }
}

const openSubject = (subject: any) => {
  const cls = selectedClass.value
  if (!cls) return
  router.push({
    name: 'admin-scores',
    params: { id: subject.id },
    query: {
      classId: cls.id,
      subjectId: subject.id,
      className: cls.name,
      subjectName: subject.name
    }
  })
}

onMounted(fetchClasses)
</script>

<template>
  <div class="space-y-6 fade-in pb-2">
    <!-- Header -->
    <div class="flex items-center gap-3">
      <div class="h-11 w-11 shrink-0 rounded-2xl bg-sky-50 border-2 border-[#BAE6FD] flex items-center justify-center text-sky-800">
        <ClipboardList class="w-5 h-5" />
      </div>
      <div class="min-w-0">
        <h1 class="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Score Entry</h1>
        <p class="text-xs sm:text-sm font-extrabold text-slate-600 uppercase tracking-widest mt-0.5">
          Enter or amend scores for any subject
        </p>
      </div>
    </div>

    <!-- Intro -->
    <div class="rounded-2xl border-2 border-sky-200 bg-sky-50/70 p-4 text-xs sm:text-sm font-bold text-slate-700">
      Use this to record scores for <strong>any subject</strong> — helpful when a subject teacher has not
      entered their marks. Pick a class, then choose the subject to open its score sheet.
    </div>

    <!-- Error -->
    <div v-if="error" class="p-4 rounded-2xl bg-red-50 text-red-800 flex items-center gap-3 border border-red-300">
      <AlertCircle class="w-5 h-5 shrink-0 text-red-600" />
      <p class="text-xs font-bold">{{ error }}</p>
    </div>

    <!-- Class selector -->
    <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-3">
      <label class="block text-xs font-black uppercase tracking-wider text-slate-700">Select Class</label>
      <div v-if="loadingClasses" class="flex items-center gap-2 text-slate-500 text-sm font-bold py-2">
        <Loader2 class="w-4 h-4 animate-spin" />
        <span>Loading classes…</span>
      </div>
      <select
        v-else
        v-model="selectedClassId"
        @change="fetchSubjects"
        class="w-full sm:w-96 bg-slate-50 border-2 border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-black text-slate-900 outline-none focus:border-sky-600"
      >
        <option value="">— Choose a class —</option>
        <option v-for="cls in classes" :key="cls.id" :value="cls.id">
          {{ cls.name }}{{ cls.level ? ' • ' + cls.level : '' }}
        </option>
      </select>
    </div>

    <!-- Subjects -->
    <div v-if="selectedClassId" class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div class="flex items-center justify-between px-5 py-4 border-b border-slate-100">
        <div class="flex items-center gap-2">
          <BookOpen class="w-4 h-4 text-sky-700" />
          <h2 class="text-sm font-black text-slate-900">Subjects</h2>
        </div>
        <span v-if="!loadingSubjects" class="text-xs font-black text-slate-500">
          {{ subjects.length }} Subject{{ subjects.length === 1 ? '' : 's' }}
        </span>
      </div>

      <div v-if="loadingSubjects" class="p-16 flex items-center justify-center">
        <Loader2 class="w-8 h-8 text-sky-700 animate-spin" />
      </div>

      <div v-else-if="subjects.length === 0" class="p-10 text-center">
        <p class="text-sm font-black text-[#0C4A6E]">No subjects configured for this class.</p>
        <p class="text-xs font-bold text-slate-500 mt-1">
          Assign subjects to the class under Classes, then come back here.
        </p>
      </div>

      <div v-else class="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <button
          v-for="sub in subjects"
          :key="sub.id"
          type="button"
          @click="openSubject(sub)"
          class="group flex items-center justify-between gap-3 rounded-xl border-2 border-slate-200 bg-white px-4 py-3.5 text-left transition hover:border-sky-400 hover:bg-sky-50 active:scale-[0.99]"
        >
          <span class="min-w-0">
            <span class="block text-sm font-black text-slate-900 truncate">{{ sub.name }}</span>
            <span v-if="sub.track" class="block text-[10px] font-black uppercase tracking-wider text-slate-500 mt-0.5">
              {{ sub.track }}
            </span>
          </span>
          <span class="shrink-0 h-9 w-9 rounded-lg bg-sky-100 border border-sky-200 text-sky-800 flex items-center justify-center group-hover:bg-sky-600 group-hover:text-white transition-colors">
            <ArrowRight class="w-4 h-4" />
          </span>
        </button>
      </div>
    </div>

    <!-- Empty state before a class is chosen -->
    <div v-else-if="!loadingClasses" class="bg-white rounded-2xl border-2 border-dashed border-slate-200 p-10 text-center">
      <Users class="w-8 h-8 text-slate-300 mx-auto" />
      <p class="text-sm font-black text-slate-500 mt-2">Choose a class to see its subjects.</p>
    </div>
  </div>
</template>

<style scoped>
.fade-in { animation: fadeIn 0.2s ease-out; }
@keyframes fadeIn {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}
</style>
