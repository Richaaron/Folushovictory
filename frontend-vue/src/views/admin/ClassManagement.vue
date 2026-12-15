<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import {
  Plus,
  Settings2,
  Users,
  School,
  Loader2,
  Search,
  Sparkles,
  BookOpen,
  TrendingUp,
  Scissors,
  Merge
} from 'lucide-vue-next'
import api from '../../services/api'
import SubjectManagementModal from '../../components/SubjectManagementModal.vue'

const classes = ref<any[]>([])
const loading = ref(true)
const promoting = ref(false)
const searchQuery = ref('')
const showAddModal = ref(false)
const showSubjectModal = ref(false)
const newClass = ref({ name: '', level: 'JSS', track: '' })
const showStudentsModal = ref(false)
const studentsInClass = ref<any[]>([])
const currentClass = ref<any>(null)
const studentsLoading = ref(false)
const studentsError = ref('')
const showConfigModal = ref(false)
const editingClass = ref<any>(null)

const showSplitModal = ref(false)
const splitTarget = ref<any>(null)
const splitSourceName = ref('')
const splitNewName = ref('')
const splitStudents = ref<any[]>([])
const splitSelected = ref<string[]>([])
const splitLoading = ref(false)
const splitStudentsLoading = ref(false)

const showMergeModal = ref(false)
const mergeSource = ref<any>(null)
const mergeTargetId = ref('')
const mergeTargetName = ref('')
const mergeLoading = ref(false)

const handlePromoteStudents = async () => {
  if (!confirm('⚡ Are you sure you want to promote ALL students to their next respective class? (e.g. Primary 1 -> Primary 2, JSS 1 -> JSS 2, SSS 1 -> SSS 2, etc.)')) {
    return
  }
  promoting.value = true
  try {
    const { data } = await api.post('/api/admin/students/promote')
    alert(`🎉 Successfully promoted ${data.count} students to their next classes!`)
    await fetchClasses()
  } catch (err: any) {
    console.error('Error promoting students:', err)
    alert(`❌ Failed to promote students: ${err.response?.data?.error || err.message}`)
  } finally {
    promoting.value = false
  }
}

const filteredClasses = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  if (!query) return classes.value
  return classes.value.filter(cls => {
    const name = cls.name?.toLowerCase() || ''
    const teacher = cls.formTeacherUsername?.toLowerCase() || ''
    const metadata = `${cls.level} ${cls.track}`.toLowerCase()
    return name.includes(query) || teacher.includes(query) || metadata.includes(query)
  })
})

const totalClasses = computed(() => classes.value.length)
const totalStudents = computed(() => {
  return classes.value.reduce((sum, cls) => {
    const count = cls.studentCount ?? cls.studentIds?.length ?? 0
    return sum + count
  }, 0)
})
const totalSubjects = computed(() => {
  return classes.value.reduce((sum, cls) => sum + (cls.subjectIds?.length || 0), 0)
})
const unassignedClasses = computed(() => classes.value.filter(cls => !cls.formTeacherUsername).length)

const fetchStudentsForClass = async (classId: string) => {
  studentsLoading.value = true
  studentsError.value = ''
  try {
    const { data } = await api.get(`/api/admin/classes/${classId}/students`)
    studentsInClass.value = data.students || []
  } catch (err: any) {
    console.error('Error fetching class students:', err)
    try {
      const { data } = await api.get('/api/admin/students', {
        params: { classId }
      })
      studentsInClass.value = data.students || []
    } catch (fallbackErr: any) {
      console.error('Error fetching class students with fallback:', fallbackErr)
      studentsError.value = fallbackErr.response?.data?.error || err.response?.data?.error || 'Failed to load students for this class.'
      studentsInClass.value = []
    }
  } finally {
    studentsLoading.value = false
  }
}

const openStudents = async (cls: any) => {
  currentClass.value = cls
  showStudentsModal.value = true
  await fetchStudentsForClass(cls.id)
}

const openConfig = (cls: any) => {
  editingClass.value = { ...cls }
  showConfigModal.value = true
}

const fetchClasses = async () => {
  loading.value = true
  try {
    const { data } = await api.get('/api/admin/classes')
    classes.value = data.classes || []
  } catch (err) {
    console.error('Error fetching classes:', err)
  } finally {
    loading.value = false
  }
}

const handleAddClass = async () => {
  if (!newClass.value.name) return
  try {
    await api.post('/api/admin/classes', newClass.value)
    showAddModal.value = false
    newClass.value = { name: '', level: 'JSS', track: '' }
    await fetchClasses()
  } catch (err) {
    console.error('Error adding class:', err)
  }
}

// Split a class into two sections (e.g. JSS 1 -> JSS 1A + JSS 1B). The backend
// also migrates each moved student's scores so no marks are lost.
function sectionParts(name: string) {
  const trimmed = String(name || '').trim()
  const m = trimmed.match(/^(.*\d)\s*([A-Za-z])$/)
  if (m) return { base: m[1].trim(), suffix: m[2].toUpperCase() }
  return { base: trimmed, suffix: '' }
}

const nextSection = (s: string) => String.fromCharCode(s.charCodeAt(0) + 1)

const openSplit = async (cls: any) => {
  splitTarget.value = cls
  const { base, suffix } = sectionParts(cls.name)
  if (suffix) {
    splitSourceName.value = `${base}${suffix}`
    splitNewName.value = `${base}${nextSection(suffix)}`
  } else {
    splitSourceName.value = `${base}A`
    splitNewName.value = `${base}B`
  }
  splitSelected.value = []
  splitStudents.value = []
  showSplitModal.value = true
  splitStudentsLoading.value = true
  try {
    const { data } = await api.get(`/api/admin/classes/${cls.id}/students`)
    splitStudents.value = data.students || []
  } catch (err) {
    console.error('Error fetching students for split:', err)
  } finally {
    splitStudentsLoading.value = false
  }
}

const toggleSplitStudent = (id: string) => {
  const i = splitSelected.value.indexOf(id)
  if (i >= 0) splitSelected.value.splice(i, 1)
  else splitSelected.value.push(id)
}

const selectAllSplit = () => {
  splitSelected.value = splitStudents.value.map((s) => s.studentId)
}
const clearSplitSelection = () => {
  splitSelected.value = []
}

const handleSplitClass = async () => {
  if (!splitTarget.value) return
  if (!splitNewName.value.trim()) {
    alert('Please enter a name for the new class.')
    return
  }
  if (!splitSourceName.value.trim()) {
    alert('Please enter a name for the original class.')
    return
  }
  splitLoading.value = true
  try {
    const { data } = await api.post(`/api/admin/classes/${splitTarget.value.id}/split`, {
      sourceName: splitSourceName.value.trim(),
      newClassName: splitNewName.value.trim(),
      studentIds: [...splitSelected.value]
    })
    showSplitModal.value = false
    const warn = data.warning ? `\n\n⚠ ${data.warning}` : ''
    alert(
      `✓ Split complete: "${data.sourceClass.name}" and "${data.newClass.name}".\n` +
      `Moved ${data.movedStudents} student(s) and migrated ${data.migratedScores} score record(s) — no scores were lost.${warn}`
    )
    await fetchClasses()
  } catch (err: any) {
    console.error('Error splitting class:', err)
    alert(`❌ Failed to split class: ${err.response?.data?.error || err.message}`)
  } finally {
    splitLoading.value = false
  }
}

// Merge a class into another one — the exact inverse of a split. The backend moves
// every student and re-keys their scores, so no marks are lost.
const mergeCandidates = computed(() => classes.value.filter((c) => c.id !== mergeSource.value?.id))

const openMerge = (cls: any) => {
  mergeSource.value = cls
  mergeTargetId.value = ''
  mergeTargetName.value = ''
  showMergeModal.value = true
}

const onMergeTargetChange = () => {
  const target = classes.value.find((c) => c.id === mergeTargetId.value)
  mergeTargetName.value = target?.name || ''
}

const handleMergeClass = async () => {
  if (!mergeSource.value) return
  if (!mergeTargetId.value) {
    alert('Choose the class to merge into.')
    return
  }
  const target = classes.value.find((c) => c.id === mergeTargetId.value)
  const label = mergeTargetName.value.trim() || target?.name || 'the selected class'
  const confirmed = confirm(
    `Merge "${mergeSource.value.name}" into "${label}"?\n\n` +
    `Every student and their marks move across, and "${mergeSource.value.name}" is removed.`
  )
  if (!confirmed) return
  mergeLoading.value = true
  try {
    const { data } = await api.post(`/api/admin/classes/${mergeSource.value.id}/merge`, {
      targetClassId: mergeTargetId.value,
      targetName: mergeTargetName.value.trim() || undefined
    })
    showMergeModal.value = false
    const warn = data.warning ? `\n\n⚠ ${data.warning}` : ''
    alert(
      `✓ Merge complete: "${data.sourceClass.name}" → "${data.targetClass.name}".\n` +
      `Moved ${data.movedStudents} student(s) and migrated ${data.migratedScores} score record(s) — no scores were lost.${warn}`
    )
    await fetchClasses()
  } catch (err: any) {
    console.error('Error merging class:', err)
    alert(`❌ Failed to merge class: ${err.response?.data?.error || err.message}`)
  } finally {
    mergeLoading.value = false
  }
}

onMounted(fetchClasses)
</script>

<template>
  <div class="space-y-6 sm:space-y-8 fade-in relative">
    <span class="floating-math" aria-hidden="true">Δ</span>
    <section class="parchment-card p-6 lg:p-8">
      <div class="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div class="max-w-2xl">
          <h1 class="academic-heading text-2xl sm:text-3xl text-[#FAFAF7]">Academic Classes</h1>
          <div class="gold-accent"></div>
          <p class="text-sm text-[#F5F0E8]/50">A refined dashboard for managing classrooms, tracking enrollment, and checking teacher coverage.</p>
        </div>

        <div class="flex flex-wrap items-center gap-3 mt-4 lg:mt-0">
          <button
            @click="handlePromoteStudents"
            :disabled="promoting"
            class="chalkboard-btn text-emerald-400 border-emerald-500/30 hover:bg-emerald-950/40"
          >
            <Loader2 v-if="promoting" class="w-4 h-4 animate-spin" />
            <TrendingUp v-else class="w-4 h-4" />
            <span>{{ promoting ? 'Promoting...' : 'Promote All Students' }}</span>
          </button>
          <button
            @click="showSubjectModal = true"
            class="chalkboard-btn"
          >
            <BookOpen class="w-4 h-4" />
            <span>Manage Subjects</span>
          </button>
          <button
            @click="showAddModal = true"
            class="chalkboard-btn chalkboard-btn-gold"
          >
            <Plus class="w-4 h-4" />
            <span>New Class</span>
          </button>
        </div>
      </div>

      <div class="grid gap-4 mt-8 sm:grid-cols-2 xl:grid-cols-4">
        <div class="rounded-xl border border-[#C9A84C]/12 bg-[#1B2A4A]/60 p-5">
          <div class="text-[9px] uppercase tracking-[0.3em] font-black text-[#C9A84C]/50">Classes</div>
          <p class="mt-4 academic-heading text-3xl text-[#FAFAF7]">{{ totalClasses }}</p>
          <p class="mt-1 text-xs text-[#F5F0E8]/40">Active class groups</p>
        </div>
        <div class="rounded-xl border border-[#C9A84C]/12 bg-[#1B2A4A]/60 p-5">
          <div class="text-[9px] uppercase tracking-[0.3em] font-black text-[#C9A84C]/50">Students</div>
          <p class="mt-4 academic-heading text-3xl text-[#FAFAF7]">{{ totalStudents }}</p>
          <p class="mt-1 text-xs text-[#F5F0E8]/40">Total enrolled</p>
        </div>
        <div class="rounded-xl border border-[#C9A84C]/12 bg-[#1B2A4A]/60 p-5">
          <div class="text-[9px] uppercase tracking-[0.3em] font-black text-[#C9A84C]/50">Subjects</div>
          <p class="mt-4 academic-heading text-3xl text-[#FAFAF7]">{{ totalSubjects }}</p>
          <p class="mt-1 text-xs text-[#F5F0E8]/40">Assigned subjects</p>
        </div>
        <div class="rounded-xl border border-[#C9A84C]/12 bg-[#1B2A4A]/60 p-5">
          <div class="text-[9px] uppercase tracking-[0.3em] font-black text-[#C9A84C]/50">Needs attention</div>
          <p class="mt-4 academic-heading text-3xl text-[#FAFAF7]">{{ unassignedClasses }}</p>
          <p class="mt-1 text-xs text-[#F5F0E8]/40">Classes without teachers</p>
        </div>
      </div>

      <div class="mt-8 grid gap-4 lg:grid-cols-[1fr_auto] items-center">
        <label class="relative block">
          <Search class="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#C9A84C]/40" />
          <input
            v-model="searchQuery"
            type="search"
            placeholder="Search classes, teachers, levels..."
            class="academic-input pl-12"
          />
        </label>
        <div class="rounded-xl border border-[#C9A84C]/12 bg-[#1B2A4A]/60 p-4 text-xs text-[#F5F0E8]/60 flex items-center gap-3">
          <Sparkles class="h-4 w-4 text-[#C9A84C]" />
          <span>{{ filteredClasses.length }} class{{ filteredClasses.length === 1 ? '' : 'es' }} visible</span>
        </div>
      </div>
    </section>

    <section class="grid gap-4 xl:grid-cols-3 xl:auto-rows-fr">
      <div v-if="loading" class="col-span-full flex min-h-[320px] items-center justify-center parchment-card">
        <Loader2 class="w-14 h-14 text-[#C9A84C]/50 animate-spin" />
      </div>

      <template v-else>
        <div v-if="filteredClasses.length === 0" class="col-span-full parchment-card p-10 text-center text-[#F5F0E8]/50 text-sm">
          No classes matched your search.
        </div>

        <div
          v-for="cls in filteredClasses"
          :key="cls.id"
          class="group relative overflow-hidden parchment-card p-6 transition-all hover:-translate-y-1 hover:border-[#C9A84C]/40"
        >
          <div class="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-[#C9A84C] to-transparent opacity-30"></div>
          <div class="flex items-start justify-between gap-4">
            <div>
              <p class="text-[10px] uppercase tracking-[0.35em] text-[#F5F0E8]/40 font-bold">{{ cls.level }} {{ cls.track || '' }}</p>
              <h2 class="academic-heading text-xl text-[#FAFAF7] mt-1">{{ cls.name }}</h2>
              <div class="mt-3 flex flex-wrap gap-2 text-xs">
                <span class="rounded-md bg-[#1B2A4A]/80 px-3 py-1 text-[#F5F0E8]/60 border border-[#C9A84C]/10">{{ cls.subjectIds?.length || 0 }} Subjects</span>
                <span class="rounded-md bg-[#1B2A4A]/80 px-3 py-1 text-[#F5F0E8]/60 border border-[#C9A84C]/10">{{ (cls.studentCount !== undefined) ? cls.studentCount : (cls.studentIds?.length || 0) }} Students</span>
              </div>
            </div>
            <div class="h-12 w-12 rounded-xl bg-[#1B2A4A]/80 border border-[#C9A84C]/20 flex items-center justify-center text-[#C9A84C]">
              <School class="h-5 w-5" />
            </div>
          </div>

          <div class="mt-5 rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-4">
            <p class="text-[9px] uppercase tracking-[0.35em] text-[#C9A84C]/50 font-bold">Form Teacher</p>
            <p class="mt-1 text-sm font-bold text-[#FAFAF7]">{{ cls.formTeacherUsername ? `@${cls.formTeacherUsername}` : 'Not Assigned' }}</p>
          </div>

          <div class="mt-5 grid grid-cols-2 gap-3">
            <button
              @click="openConfig(cls)"
              class="chalkboard-btn text-[10px] justify-center"
            >
              <Settings2 class="w-3 h-3" />
              Configure
            </button>
            <button
              @click.prevent="openStudents(cls)"
              class="chalkboard-btn chalkboard-btn-gold text-[10px] justify-center"
            >
              <Users class="w-3 h-3" />
              View Students
            </button>
          </div>

          <button
            @click="openSplit(cls)"
            class="mt-3 w-full chalkboard-btn text-[10px] justify-center text-sky-300 border-sky-500/30 hover:bg-sky-950/40"
          >
            <Scissors class="w-3 h-3" />
            Split into two classes
          </button>

          <button
            @click="openMerge(cls)"
            class="mt-3 w-full chalkboard-btn text-[10px] justify-center text-amber-300 border-amber-500/30 hover:bg-amber-950/40"
          >
            <Merge class="w-3 h-3" />
            Merge into another class
          </button>
        </div>
      </template>
    </section>

    <transition name="fade">
      <div v-if="showAddModal" class="fixed inset-0 z-[100] flex items-start justify-center px-4 pb-8 pt-20 sm:items-center sm:p-6">
        <div class="absolute inset-0 bg-[#1B2A4A]/80 backdrop-blur-sm" @click="showAddModal = false"></div>
        <div class="parchment-card relative z-10 w-full max-w-lg p-6 sm:p-8 shadow-2xl">
          <div class="flex items-center justify-between gap-4">
            <div>
              <p class="text-[10px] uppercase tracking-[0.35em] text-[#C9A84C]/50 font-bold">Create class</p>
              <h2 class="academic-heading text-2xl text-[#FAFAF7] mt-1">New classroom</h2>
            </div>
            <button @click="showAddModal = false" class="p-2 rounded-xl bg-[#1B2A4A]/80 border border-[#C9A84C]/12 text-[#F5F0E8]/50 hover:text-[#C9A84C] transition-all">Close</button>
          </div>

          <div class="mt-8 space-y-5">
            <div>
              <label class="text-xs font-bold text-[#C9A84C]/70 block mb-2 uppercase tracking-wider">Class name</label>
              <input v-model="newClass.name" placeholder="e.g. JSS 1A" class="academic-input" />
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label class="text-xs font-bold text-[#C9A84C]/70 block mb-2 uppercase tracking-wider">Level</label>
                <select v-model="newClass.level" class="academic-select">
                  <option>Pre Nursery</option>
                  <option>Nursery 1</option>
                  <option>Nursery 2</option>
                  <option>PRIMARY</option>
                  <option>JSS</option>
                  <option>SSS</option>
                </select>
              </div>
              <div>
                <label class="text-xs font-bold text-[#C9A84C]/70 block mb-2 uppercase tracking-wider">Track</label>
                <input v-model="newClass.track" placeholder="e.g. Science" class="academic-input" />
              </div>
            </div>

            <div class="flex flex-col gap-3 pt-3 sm:flex-row">
              <button @click="showAddModal = false" class="chalkboard-btn flex-1">Cancel</button>
              <button @click="handleAddClass" class="chalkboard-btn chalkboard-btn-gold flex-[2]">Create class</button>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <transition name="fade">
      <div v-if="showStudentsModal" class="fixed inset-0 z-[110] flex items-start justify-center px-4 pb-8 pt-20 sm:items-center sm:p-6">
        <div class="absolute inset-0 bg-[#1B2A4A]/80 backdrop-blur-sm" @click="showStudentsModal = false"></div>
        <div class="parchment-card relative z-10 w-full max-w-3xl p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
          <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p class="text-[10px] uppercase tracking-[0.35em] text-[#C9A84C]/50 font-bold">Class roster</p>
              <h2 class="academic-heading text-2xl text-[#FAFAF7] mt-1">{{ currentClass?.name }}</h2>
            </div>
            <button @click="showStudentsModal = false" class="chalkboard-btn text-[10px]">Close</button>
          </div>

          <div class="mt-6">
            <div v-if="studentsLoading" class="flex min-h-[220px] items-center justify-center">
              <Loader2 class="w-10 h-10 text-[#C9A84C]/50 animate-spin" />
            </div>
            <div v-else-if="studentsError" class="rounded-xl border border-[#8B3A52]/30 bg-[#8B3A52]/10 p-6 text-sm text-[#B45A74]">{{ studentsError }}</div>
            <div v-else-if="studentsInClass.length === 0" class="rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-6 text-center text-[#F5F0E8]/50">No students are currently assigned to this class.</div>
            <ul v-else class="mt-4 grid gap-3">
              <li v-for="s in studentsInClass" :key="s.studentId" class="rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-4 grid grid-cols-[1fr_auto] gap-4">
                <div>
                  <p class="font-bold text-[#FAFAF7]">{{ s.lastName }} {{ s.firstName }}</p>
                  <p class="text-xs text-[#F5F0E8]/50 mt-0.5">{{ s.studentId }}</p>
                </div>
                <p class="self-center text-xs text-[#F5F0E8]/50">{{ s.parentName || 'No parent listed' }}</p>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </transition>

    <transition name="fade">
      <div v-if="showConfigModal" class="fixed inset-0 z-[110] flex items-start justify-center px-4 pb-8 pt-20 sm:items-center sm:p-6">
        <div class="absolute inset-0 bg-[#1B2A4A]/80 backdrop-blur-sm" @click="showConfigModal = false"></div>
        <div class="parchment-card relative z-10 w-full max-w-lg p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto">
          <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p class="text-[10px] uppercase tracking-[0.35em] text-[#C9A84C]/50 font-bold">Class details</p>
              <h2 class="academic-heading text-2xl text-[#FAFAF7] mt-1">{{ editingClass?.name }}</h2>
            </div>
            <button @click="showConfigModal = false" class="chalkboard-btn text-[10px]">Close</button>
          </div>

          <div class="mt-8 space-y-5">
            <div class="rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-5">
              <p class="text-[9px] uppercase tracking-[0.35em] text-[#C9A84C]/50 font-bold">Class information</p>
              <div class="mt-4 space-y-3 text-sm text-[#F5F0E8]/60">
                <div class="flex items-center justify-between gap-3">
                  <span>Name</span>
                  <strong class="text-[#FAFAF7]">{{ editingClass?.name }}</strong>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <span>Level</span>
                  <strong class="text-[#FAFAF7]">{{ editingClass?.level }}</strong>
                </div>
                <div class="flex items-center justify-between gap-3">
                  <span>Track</span>
                  <strong class="text-[#FAFAF7]">{{ editingClass?.track || '—' }}</strong>
                </div>
              </div>
            </div>

            <div class="rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-5">
              <p class="text-[9px] uppercase tracking-[0.35em] text-[#C9A84C]/50 font-bold">Form teacher</p>
              <p class="mt-3 text-sm font-bold text-[#FAFAF7]">{{ editingClass?.formTeacherUsername ? `@${editingClass.formTeacherUsername}` : 'Not Assigned' }}</p>
            </div>

            <div class="rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-5">
              <p class="text-[9px] uppercase tracking-[0.35em] text-[#C9A84C]/50 font-bold">Subject count</p>
              <p class="mt-3 text-sm font-bold text-[#FAFAF7]">{{ editingClass?.subjectIds?.length || 0 }} subjects</p>
            </div>

            <button @click="showConfigModal = false" class="chalkboard-btn w-full justify-center">Done</button>
          </div>
        </div>
      </div>
    </transition>

    <transition name="fade">
      <div v-if="showSplitModal" class="fixed inset-0 z-[115] flex items-end justify-center sm:items-center sm:p-6">
        <div class="absolute inset-0 bg-[#1B2A4A]/80 backdrop-blur-sm" @click="showSplitModal = false"></div>
        <div class="parchment-card relative z-10 flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-b-none shadow-2xl sm:max-h-[90vh] sm:rounded-b-xl">
          <!-- Fixed header -->
          <div class="flex items-start justify-between gap-4 border-b border-[#C9A84C]/12 p-5 sm:p-6">
            <div class="min-w-0">
              <p class="text-[10px] uppercase tracking-[0.35em] text-[#C9A84C]/50 font-bold">Split class</p>
              <h2 class="academic-heading text-xl sm:text-2xl text-[#FAFAF7] mt-1 truncate">{{ splitTarget?.name }}</h2>
            </div>
            <button @click="showSplitModal = false" class="chalkboard-btn text-[10px] shrink-0">Close</button>
          </div>

          <!-- Scrollable body -->
          <div class="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            <div class="rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-4 text-xs text-[#F5F0E8]/60">
              Splitting creates a second class and moves the students you select into it.
              Every score already recorded for those students is carried across automatically — no marks are lost.
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <label class="text-xs font-bold text-[#C9A84C]/70 block mb-2 uppercase tracking-wider">Original class name</label>
                <input v-model="splitSourceName" class="academic-input" placeholder="e.g. JSS 1A" />
              </div>
              <div>
                <label class="text-xs font-bold text-[#C9A84C]/70 block mb-2 uppercase tracking-wider">New class name</label>
                <input v-model="splitNewName" class="academic-input" placeholder="e.g. JSS 1B" />
              </div>
            </div>

            <div class="flex items-center justify-between gap-3">
              <p class="text-xs font-bold text-[#C9A84C]/70 uppercase tracking-wider">
                Move students
                <span class="ml-2 normal-case font-normal text-[#F5F0E8]/50">{{ splitSelected.length }} selected</span>
              </p>
              <div class="flex gap-2">
                <button @click="selectAllSplit" class="chalkboard-btn text-[10px]">Select all</button>
                <button @click="clearSplitSelection" class="chalkboard-btn text-[10px]">Clear</button>
              </div>
            </div>

            <div>
              <div v-if="splitStudentsLoading" class="flex min-h-[120px] items-center justify-center">
                <Loader2 class="w-8 h-8 text-[#C9A84C]/50 animate-spin" />
              </div>
              <div v-else-if="splitStudents.length === 0" class="rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-6 text-center text-[#F5F0E8]/50 text-sm">
                This class has no students to move.
              </div>
              <ul v-else class="grid gap-2">
                <li
                  v-for="s in splitStudents"
                  :key="s.studentId"
                  class="cursor-pointer rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-3 flex items-center gap-3 transition-colors"
                  :class="{ 'border-[#C9A84C]/50 bg-[#C9A84C]/10': splitSelected.includes(s.studentId) }"
                  @click="toggleSplitStudent(s.studentId)"
                >
                  <input type="checkbox" :checked="splitSelected.includes(s.studentId)" class="pointer-events-none h-4 w-4 accent-[#C9A84C]" />
                  <div class="min-w-0">
                    <p class="font-bold text-[#FAFAF7] truncate">{{ s.lastName }} {{ s.firstName }}</p>
                    <p class="text-xs text-[#F5F0E8]/50 mt-0.5">{{ s.studentId }}</p>
                  </div>
                </li>
              </ul>
            </div>
          </div>

          <!-- Sticky footer actions: always visible, even on mobile -->
          <div class="flex flex-col gap-3 border-t border-[#C9A84C]/12 bg-[#1B2A4A] p-4 sm:flex-row sm:p-6">
            <button @click="handleSplitClass" :disabled="splitLoading" class="chalkboard-btn chalkboard-btn-gold justify-center order-1 sm:order-2 sm:flex-[2]">
              <Loader2 v-if="splitLoading" class="w-4 h-4 animate-spin" />
              <Scissors v-else class="w-4 h-4" />
              <span>{{ splitLoading ? 'Splitting...' : 'Split class' }}</span>
            </button>
            <button @click="showSplitModal = false" class="chalkboard-btn justify-center order-2 sm:order-1 sm:flex-1">Cancel</button>
          </div>
        </div>
      </div>
    </transition>

    <transition name="fade">
      <div v-if="showMergeModal" class="fixed inset-0 z-[115] flex items-end justify-center sm:items-center sm:p-6">
        <div class="absolute inset-0 bg-[#1B2A4A]/80 backdrop-blur-sm" @click="showMergeModal = false"></div>
        <div class="parchment-card relative z-10 flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-b-none shadow-2xl sm:max-h-[90vh] sm:rounded-b-xl">
          <!-- Fixed header -->
          <div class="flex items-start justify-between gap-4 border-b border-[#C9A84C]/12 p-5 sm:p-6">
            <div class="min-w-0">
              <p class="text-[10px] uppercase tracking-[0.35em] text-[#C9A84C]/50 font-bold">Merge class</p>
              <h2 class="academic-heading text-xl sm:text-2xl text-[#FAFAF7] mt-1 truncate">{{ mergeSource?.name }}</h2>
            </div>
            <button @click="showMergeModal = false" class="chalkboard-btn text-[10px] shrink-0">Close</button>
          </div>

          <!-- Scrollable body -->
          <div class="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            <div class="rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-4 text-xs text-[#F5F0E8]/60">
              Merging moves every student and their marks into the class you choose, then removes
              "{{ mergeSource?.name }}". It is the exact reverse of a split — no scores are lost.
            </div>

            <div>
              <label class="text-xs font-bold text-[#C9A84C]/70 block mb-2 uppercase tracking-wider">Merge into</label>
              <select v-model="mergeTargetId" class="academic-select" @change="onMergeTargetChange">
                <option value="">Select a class…</option>
                <option v-for="c in mergeCandidates" :key="c.id" :value="c.id">
                  {{ c.name }} ({{ (c.studentCount !== undefined) ? c.studentCount : (c.studentIds?.length || 0) }} students)
                </option>
              </select>
              <p v-if="mergeCandidates.length === 0" class="mt-2 text-xs text-[#F5F0E8]/50">
                There is no other class to merge into yet.
              </p>
            </div>

            <div>
              <label class="text-xs font-bold text-[#C9A84C]/70 block mb-2 uppercase tracking-wider">Name of the combined class</label>
              <input v-model="mergeTargetName" class="academic-input" placeholder="e.g. JSS 1" />
            </div>
          </div>

          <!-- Sticky footer actions: always visible, even on mobile -->
          <div class="flex flex-col gap-3 border-t border-[#C9A84C]/12 bg-[#1B2A4A] p-4 sm:flex-row sm:p-6">
            <button
              @click="handleMergeClass"
              :disabled="mergeLoading || !mergeTargetId"
              class="chalkboard-btn chalkboard-btn-gold justify-center order-1 sm:order-2 sm:flex-[2] disabled:opacity-50"
            >
              <Loader2 v-if="mergeLoading" class="w-4 h-4 animate-spin" />
              <Merge v-else class="w-4 h-4" />
              <span>{{ mergeLoading ? 'Merging...' : 'Merge classes' }}</span>
            </button>
            <button @click="showMergeModal = false" class="chalkboard-btn justify-center order-2 sm:order-1 sm:flex-1">Cancel</button>
          </div>
        </div>
      </div>
    </transition>

    <!-- Subject Management Modal -->
    <SubjectManagementModal 
      :show="showSubjectModal" 
      apiEndpoint="/api/admin/subjects" 
      @close="showSubjectModal = false" 
      @update="fetchClasses"
    />
  </div>
</template>
