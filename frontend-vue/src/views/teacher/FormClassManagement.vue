<script setup lang="ts">
import { ref, onMounted, computed, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { 
  ArrowLeft, 
  Save, 
  Loader2, 
  AlertCircle,
  FileText,
  Send,
  Printer,
  BarChart3,
  UserPlus,
  Edit2,
  Trash2,
  BookOpen,
  Sliders,
  X,
  ChevronDown,
  Activity,
  Sparkles
} from 'lucide-vue-next'
import api from '../../services/api'
import SubjectManagementModal from '../../components/SubjectManagementModal.vue'
import ClassSubjectEnrollmentModal from '../../components/ClassSubjectEnrollmentModal.vue'
import StudentSubjectPicker from '../../components/StudentSubjectPicker.vue'
import { generateSessionOptions, getCurrentSession } from '../../utils/sessions'

const route = useRoute()
const router = useRouter()

const classId = route.params.classId as string
const className = route.query.className as string

const students = ref<any[]>([])
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const success = ref(false)
const releaseMessage = ref('')
const releaseError = ref('')
const generating = ref(false)
const generateMessage = ref('')

const session = ref(String(route.query.session || ''))
const term = ref(String(route.query.term || ''))
const sessionOptions = ref(generateSessionOptions().reverse())
const academicSettingsLoaded = ref(false)
const activeSchoolSession = ref('')
const isCurrentSession = computed(() => session.value === activeSchoolSession.value)

const canAddStudents = ref(false)
const currentClass = ref<any>(null)
const showAddModal = ref(false)
const showEditModal = ref(false)
const showSubjectModal = ref(false)
const showEnrollmentMatrixModal = ref(false)
const actionsMenuOpen = ref(false)
const editingStudent = ref<any>(null)
const editedStudent = ref({
  firstName: '',
  lastName: '',
  gender: 'Male',
  parentName: '',
  parentEmail: '',
  stream: '',
  subjectIds: [] as string[]
})

const allSubjects = ref<any[]>([])

// Psychomotor domain skills (must match backend PsychomotorSkills).
const psychomotorSkills = [
  { key: 'handwriting', label: 'Handwriting' },
  { key: 'drawing', label: 'Drawing & Painting' },
  { key: 'sports', label: 'Sports & Games' },
  { key: 'tools', label: 'Handling of Tools' },
  { key: 'music', label: 'Musical Skills' },
  { key: 'speech', label: 'Speech & Communication' }
]
const psychomotorScale = [
  { value: 5, label: '5 · Excellent' },
  { value: 4, label: '4 · Very Good' },
  { value: 3, label: '3 · Good' },
  { value: 2, label: '2 · Fair' },
  { value: 1, label: '1 · Poor' }
]
const savingPsychomotor = ref(false)

const fetchSubjects = async () => {
  try {
    const { data } = await api.get('/api/teacher/subjects')
    allSubjects.value = data.subjects || []
  } catch (err) {
    console.error('Error fetching subjects:', err)
  }
}

const classLevel = computed(() => {
  const name = String(currentClass.value?.name || '').toUpperCase()
  if (name.includes('SSS')) return 'SSS'
  if (name.includes('JSS')) return 'JSS'
  if (name.includes('PRY') || name.includes('PRIMARY') || name.includes('NUR')) return 'Primary'
  return ''
})

const isSSS = computed(() => {
  return currentClass.value?.name?.includes('SSS')
})

const newStudent = ref({
  firstName: '',
  lastName: '',
  gender: 'Male',
  parentName: '',
  parentEmail: '',
  stream: '',
  subjectIds: [] as string[]
})

const openAddStudentModal = () => {
  const levelSubjectIds = allSubjects.value
    .filter((s: any) => !classLevel.value || String(s.level || '').toUpperCase().includes(classLevel.value))
    .map((s: any) => s.id)
  newStudent.value = {
    firstName: '',
    lastName: '',
    gender: 'Male',
    parentName: '',
    parentEmail: '',
    stream: '',
    subjectIds: levelSubjectIds
  }
  showAddModal.value = true
}

const fetchStudents = async () => {
  loading.value = true
  try {
    const studentsResp = await api.get(`/api/teacher/classes/${classId}/students`, {
      params: { session: session.value, term: term.value }
    })
    students.value = studentsResp.data.students.map((s: any) => ({
      ...s,
      remark: s.remark || '',
      psychomotor: s.psychomotor && typeof s.psychomotor === 'object' ? { ...s.psychomotor } : {}
    }))
    canAddStudents.value = !!studentsResp.data.canAddStudents
    currentClass.value = studentsResp.data.class
  } catch (err) {
    error.value = 'Failed to load class students'
  } finally {
    loading.value = false
  }
}

const initializeAcademicPeriod = async () => {
  loading.value = true
  try {
    const { data } = await api.get('/api/config/school')
    const currentSession = String(data?.currentSession || '').trim()
    const currentTerm = String(data?.currentTerm || '').trim()
    activeSchoolSession.value = currentSession || getCurrentSession()
    session.value = String(route.query.session || activeSchoolSession.value)
    term.value = String(route.query.term || currentTerm || 'First')
    if (session.value && !sessionOptions.value.includes(session.value)) {
      sessionOptions.value = [session.value, ...sessionOptions.value]
    }
    await nextTick()
    academicSettingsLoaded.value = true
    await fetchStudents()
  } catch (err) {
    console.error('Error loading current academic period:', err)
    error.value = 'Failed to load the current school session and term'
    loading.value = false
  }
}

const handleAddStudent = async () => {
  if (!newStudent.value.firstName || !newStudent.value.lastName) {
    alert('❌ Please enter both first name and last name.')
    return
  }
  try {
    await api.post('/api/teacher/students', {
      ...newStudent.value,
      classId: classId
    })
    showAddModal.value = false
    newStudent.value = {
      firstName: '',
      lastName: '',
      gender: 'Male',
      parentName: '',
      parentEmail: '',
      stream: '',
      subjectIds: []
    }
    await fetchStudents()
  } catch (err: any) {
    console.error('Error adding student:', err)
    const errorMsg = err.response?.data?.error || err.message || 'Unknown error'
    alert(`❌ Enrollment Failed: ${errorMsg}`)
  }
}

const openEditModal = (student: any) => {
  editingStudent.value = student
  editedStudent.value = {
    firstName: student.firstName || '',
    lastName: student.lastName || '',
    gender: student.gender || 'Male',
    parentName: student.parentName || '',
    parentEmail: student.parentEmail || '',
    stream: student.stream || '',
    subjectIds: Array.isArray(student.subjectIds) ? [...student.subjectIds] : []
  }
  showEditModal.value = true
}

const handleUpdateStudent = async () => {
  if (!editingStudent.value) return
  if (!editedStudent.value.firstName || !editedStudent.value.lastName) {
    alert('❌ Please enter both first name and last name.')
    return
  }

  try {
    await api.put(`/api/teacher/students/${editingStudent.value.studentId}`, {
      ...editedStudent.value,
      classId,
      subjectIds: editedStudent.value.subjectIds
    })
    showEditModal.value = false
    editingStudent.value = null
    await fetchStudents()
  } catch (err: any) {
    console.error('Error updating student:', err)
    const errorMsg = err.response?.data?.error || err.message || 'Unknown error'
    alert(`❌ Update Failed: ${errorMsg}`)
  }
}

const handleDeleteStudent = async (studentId: string) => {
  if (!confirm(`Delete this student record?\n\nThis permanently erases the student AND all of their entered scores/results for every session and term. This action cannot be undone.`)) return
  try {
    await api.delete(`/api/teacher/students/${studentId}`)
    await fetchStudents()
  } catch (err: any) {
    console.error('Error deleting student:', err)
    const errorMsg = err.response?.data?.error || err.message || 'Unknown error'
    alert(`❌ Deletion Failed: ${errorMsg}`)
  }
}

const handleSaveRemark = async (studentId: string, remark: string) => {
  try {
    await api.post('/api/teacher/remarks', {
      session: session.value,
      term: term.value,
      studentId,
      teacherRemark: remark
    })
    return true
  } catch (err) {
    console.error('Error saving remark:', err)
    return false
  }
}

const saveAllRemarks = async () => {
  saving.value = true
  error.value = ''
  success.value = false
  try {
    const promises = students.value.map(s => handleSaveRemark(s.studentId, s.remark))
    const results = await Promise.all(promises)
    if (results.every(r => r)) {
      success.value = true
      setTimeout(() => { success.value = false }, 3000)
    } else {
      error.value = 'Some remarks failed to save'
    }
  } catch (err) {
    error.value = 'Failed to save remarks'
  } finally {
    saving.value = false
  }
}

const generateRemarks = async () => {
  if (!students.value.length) return
  const pendingCount = students.value.filter(s => !String(s.remark || '').trim()).length
  const overwrite = pendingCount === 0
  const confirmMsg = overwrite
    ? `Every student already has a remark. Regenerate and overwrite remarks for all ${students.value.length} students based on their ${term.value} term performance?`
    : `Auto-generate remarks for the ${pendingCount} student(s) who don't have one yet, based on their ${term.value} term performance?`
  if (!confirm(confirmMsg)) return

  generating.value = true
  error.value = ''
  generateMessage.value = ''
  try {
    const { data } = await api.post(`/api/teacher/classes/${classId}/remarks/auto`, {
      session: session.value,
      term: term.value,
      overwrite
    })
    const generatedMap = new Map(
      (data.generated || []).map((g: any) => [String(g.studentId).toLowerCase(), g.remark])
    )
    students.value.forEach((s: any) => {
      const key = String(s.studentId).toLowerCase()
      if (generatedMap.has(key)) s.remark = generatedMap.get(key)
    })
    const count = data.generated?.length || 0
    const skippedList: any[] = data.skipped || []
    const noDataCount = skippedList.filter((s) => s.reason === 'no performance data yet').length
    const parts: string[] = []
    if (count) parts.push(`Generated remarks for ${count} student${count === 1 ? '' : 's'}`)
    if (noDataCount) parts.push(`${noDataCount} skipped (no scores yet)`)
    generateMessage.value = parts.length
      ? `${parts.join(' · ')}. Review and save when ready.`
      : 'Nothing to generate — every student already has a remark or no scores yet.'
    window.setTimeout(() => { generateMessage.value = '' }, 6000)
  } catch (err: any) {
    console.error('Error generating remarks:', err)
    error.value = err.response?.data?.error || err.message || 'Failed to generate remarks'
  } finally {
    generating.value = false
  }
}

const psychomotorFilledCount = (student: any) =>
  psychomotorSkills.filter((skill) => {
    const value = student.psychomotor?.[skill.key]
    return value !== undefined && value !== null && value !== ''
  }).length

const handleSavePsychomotor = async (student: any) => {
  try {
    await api.post('/api/teacher/psychomotor', {
      session: session.value,
      term: term.value,
      studentId: student.studentId,
      ratings: student.psychomotor || {}
    })
    return true
  } catch (err) {
    console.error('Error saving psychomotor:', err)
    return false
  }
}

const saveAllPsychomotor = async () => {
  savingPsychomotor.value = true
  error.value = ''
  success.value = false
  try {
    const results = await Promise.all(students.value.map((s) => handleSavePsychomotor(s)))
    if (results.every(Boolean)) {
      success.value = true
      setTimeout(() => { success.value = false }, 3000)
    } else {
      error.value = 'Some psychomotor records failed to save'
    }
  } catch (err) {
    error.value = 'Failed to save psychomotor records'
  } finally {
    savingPsychomotor.value = false
  }
}

const releaseResult = async (studentId: string, released: boolean) => {
  releaseMessage.value = ''
  releaseError.value = ''
  try {
    await api.post('/api/teacher/results/release', {
      session: session.value,
      term: term.value,
      studentId,
      released
    })
    const student = students.value.find(s => s.studentId === studentId)
    if (student) student.released = released
    releaseMessage.value = released ? 'Result successfully released.' : 'Result successfully revoked.'
    window.setTimeout(() => { releaseMessage.value = '' }, 3000)
  } catch (err: any) {
    console.error('Error releasing result:', err)
    releaseError.value = err.response?.data?.error || err.message || 'Failed to update release status.'
  }
}

watch([session, term], () => {
  if (academicSettingsLoaded.value) fetchStudents()
})

const setPresetRemark = (student: any, text: string) => {
  student.remark = text
}

const scrollToPsychomotor = () => {
  document.getElementById('psychomotor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

onMounted(async () => {
  await Promise.all([initializeAcademicPeriod(), fetchSubjects()])
  if (route.query.focus === 'psychomotor') {
    await nextTick()
    scrollToPsychomotor()
  }
})
</script>

<template>
  <div class="fm-page fade-in">
    <!-- Alerts -->
    <div v-if="releaseMessage" class="fm-alert fm-alert-success">{{ releaseMessage }}</div>
    <div v-if="releaseError" class="fm-alert fm-alert-error">{{ releaseError }}</div>
    <div v-if="generateMessage" class="fm-alert fm-alert-info">{{ generateMessage }}</div>

    <!-- Toolbar -->
    <div class="fm-card">
      <div class="fm-toolbar">
        <div class="fm-toolbar-title">
          <button class="fm-btn fm-btn-icon" @click="router.back()" title="Back" aria-label="Back">
            <ArrowLeft class="w-4 h-4" />
          </button>
          <div class="min-w-0">
            <h1 class="fm-title">Class Management</h1>
            <p class="fm-subtitle truncate">{{ className }} · Form teacher</p>
          </div>
        </div>

        <div class="fm-toolbar-actions">
          <div class="fm-field-inline">
            <label class="fm-label" for="fm-session">Session</label>
            <select id="fm-session" v-model="session" class="fm-select">
              <option v-for="s in sessionOptions" :key="s" :value="s">{{ s }}</option>
            </select>
          </div>
          <div class="fm-field-inline">
            <label class="fm-label" for="fm-term">Term</label>
            <select id="fm-term" v-model="term" class="fm-select">
              <option>First</option>
              <option>Second</option>
              <option>Third</option>
            </select>
          </div>
          <button
            v-if="canAddStudents && isCurrentSession"
            class="fm-btn fm-btn-primary"
            @click="openAddStudentModal"
          >
            <UserPlus class="w-4 h-4" /> Add Student
          </button>

          <button class="fm-btn fm-btn-secondary" @click="scrollToPsychomotor">
            <Activity class="w-4 h-4" /> Psychomotor
          </button>

          <div class="fm-menu-wrap">
            <button
              class="fm-btn fm-btn-secondary"
              @click="actionsMenuOpen = !actionsMenuOpen"
              aria-haspopup="menu"
              :aria-expanded="actionsMenuOpen"
            >
              More <ChevronDown class="w-4 h-4" />
            </button>
            <div v-if="actionsMenuOpen" class="fm-menu-scrim" @click="actionsMenuOpen = false"></div>
            <div v-if="actionsMenuOpen" class="fm-menu" role="menu">
              <button
                class="fm-menu-item"
                role="menuitem"
                @click="actionsMenuOpen = false; router.push({ name: 'bulk-reports', params: { classId }, query: { session, term } })"
              >
                <Printer class="w-4 h-4" /> Bulk Reports
              </button>
              <button
                class="fm-menu-item"
                role="menuitem"
                @click="actionsMenuOpen = false; router.push({ name: 'teacher-broadsheet', params: { classId }, query: { className, session, term } })"
              >
                <BarChart3 class="w-4 h-4" /> Broadsheet
              </button>
              <button
                class="fm-menu-item"
                role="menuitem"
                @click="actionsMenuOpen = false; showEnrollmentMatrixModal = true"
              >
                <Sliders class="w-4 h-4" /> Subject Enrollment
              </button>
              <button
                class="fm-menu-item"
                role="menuitem"
                @click="actionsMenuOpen = false; showSubjectModal = true"
              >
                <BookOpen class="w-4 h-4" /> Subjects
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Stats -->
    <div class="fm-stats">
      <div class="fm-stat">
        <p class="fm-stat-value">{{ students.length }}</p>
        <p class="fm-stat-label">Students</p>
      </div>
      <div class="fm-stat">
        <p class="fm-stat-value">{{ students.filter(s => !s.remark).length }}</p>
        <p class="fm-stat-label">Pending</p>
      </div>
      <div class="fm-stat">
        <p class="fm-stat-value">{{ students.filter(s => s.released).length }}</p>
        <p class="fm-stat-label">Released</p>
      </div>
    </div>

    <!-- Students -->
    <section class="fm-card">
      <div class="fm-card-head fm-head-row">
        <div>
          <h2 class="fm-card-title">Students &amp; Remarks</h2>
          <p class="fm-card-desc">Remarks are generated automatically from each student's performance. Review, adjust if needed, then publish.</p>
        </div>
        <div class="fm-head-actions">
          <button class="fm-btn fm-btn-secondary" @click="generateRemarks" :disabled="generating || !students.length">
            <Loader2 v-if="generating" class="w-4 h-4 animate-spin" />
            <Sparkles v-else class="w-4 h-4" />
            {{ generating ? 'Generating...' : 'Auto-generate' }}
          </button>
          <button class="fm-btn fm-btn-primary fm-desktop-only" @click="saveAllRemarks" :disabled="saving">
            <Loader2 v-if="saving" class="w-4 h-4 animate-spin" />
            <Save v-else class="w-4 h-4" />
            {{ saving ? 'Saving...' : 'Save Remarks' }}
          </button>
        </div>
      </div>

      <div v-if="loading" class="fm-empty">
        <Loader2 class="w-8 h-8 animate-spin fm-stat-icon" />
      </div>

      <template v-else>
        <!-- Mobile: one card per student -->
        <div class="fm-mobile-list">
          <article v-for="st in students" :key="st.studentId" class="fm-student-card">
            <div class="fm-student-head">
              <div class="fm-student-id">
                <div class="fm-avatar">{{ st.lastName[0] }}{{ st.firstName[0] }}</div>
                <div class="min-w-0">
                  <p class="fm-name truncate">{{ st.lastName }} {{ st.firstName }}</p>
                  <p class="fm-id">{{ st.studentId }}</p>
                </div>
              </div>
              <span class="fm-badge" :class="st.released ? 'fm-badge-published' : 'fm-badge-draft'">
                <span class="fm-badge-dot"></span>
                {{ st.released ? 'Published' : 'Draft' }}
              </span>
            </div>

            <div>
              <label class="fm-label">Form teacher's remark</label>
              <textarea
                v-model="st.remark"
                rows="2"
                class="fm-textarea"
                placeholder="Type a remark or tap a preset below..."
              ></textarea>
              <div class="fm-presets">
                <button type="button" class="fm-preset" @click="setPresetRemark(st, 'An outstanding academic performance. Keep up the high standard.')">Outstanding</button>
                <button type="button" class="fm-preset" @click="setPresetRemark(st, 'A commendable performance with impressive discipline.')">Commendable</button>
                <button type="button" class="fm-preset" @click="setPresetRemark(st, 'Good effort shown, but capable of higher achievement.')">Can do better</button>
              </div>
            </div>

            <div class="fm-row-actions">
              <button class="fm-btn fm-btn-secondary" @click="router.push({ name: 'student-report', params: { studentId: st.studentId }, query: { session: session, term: term, preview: 'true' } })">
                <FileText class="w-4 h-4" /> Report
              </button>
              <button v-if="!st.released" class="fm-btn fm-btn-success" @click="releaseResult(st.studentId, true)">
                <Send class="w-4 h-4" /> Publish
              </button>
              <button v-else class="fm-btn fm-btn-danger" @click="releaseResult(st.studentId, false)">
                <AlertCircle class="w-4 h-4" /> Revoke
              </button>
              <button v-if="isCurrentSession" class="fm-btn fm-btn-icon" @click="openEditModal(st)" title="Edit student" aria-label="Edit student">
                <Edit2 class="w-4 h-4" />
              </button>
              <button v-if="isCurrentSession" class="fm-btn fm-btn-icon fm-btn-icon-danger" @click="handleDeleteStudent(st.studentId)" title="Delete student" aria-label="Delete student">
                <Trash2 class="w-4 h-4" />
              </button>
            </div>
          </article>
        </div>

        <!-- Desktop: table -->
        <div class="fm-table-wrap fm-desktop-block">
          <table class="fm-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Form teacher's remark</th>
                <th class="fm-cell-center">Status</th>
                <th class="fm-cell-center">Actions</th>
              </tr>
            </thead>
            <tbody v-if="students.length > 0">
              <tr v-for="st in students" :key="st.studentId">
                <td>
                  <div class="fm-student-id">
                    <div class="fm-avatar">{{ st.lastName[0] }}{{ st.firstName[0] }}</div>
                    <div class="min-w-0">
                      <p class="fm-name">{{ st.lastName }} {{ st.firstName }}</p>
                      <p class="fm-id">{{ st.studentId }}</p>
                    </div>
                  </div>
                </td>
                <td style="min-width: 300px">
                  <textarea v-model="st.remark" rows="2" class="fm-textarea" placeholder="Write a remark..."></textarea>
                </td>
                <td class="fm-cell-center">
                  <span class="fm-badge" :class="st.released ? 'fm-badge-published' : 'fm-badge-draft'">
                    <span class="fm-badge-dot"></span>
                    {{ st.released ? 'Published' : 'Draft' }}
                  </span>
                </td>
                <td class="fm-cell-center">
                  <div class="fm-cell-actions">
                    <button v-if="isCurrentSession" class="fm-btn fm-btn-icon" @click="openEditModal(st)" title="Edit student" aria-label="Edit student">
                      <Edit2 class="w-4 h-4" />
                    </button>
                    <button class="fm-btn fm-btn-icon" @click="router.push({ name: 'student-report', params: { studentId: st.studentId }, query: { session: session, term: term, preview: 'true' } })" title="Preview report" aria-label="Preview report">
                      <FileText class="w-4 h-4" />
                    </button>
                    <button v-if="isCurrentSession" class="fm-btn fm-btn-icon fm-btn-icon-danger" @click="handleDeleteStudent(st.studentId)" title="Delete student" aria-label="Delete student">
                      <Trash2 class="w-4 h-4" />
                    </button>
                    <button v-if="!st.released" class="fm-btn fm-btn-success" @click="releaseResult(st.studentId, true)">
                      <Send class="w-3.5 h-3.5" /> Release
                    </button>
                    <button v-else class="fm-btn fm-btn-danger" @click="releaseResult(st.studentId, false)">
                      <AlertCircle class="w-3.5 h-3.5" /> Revoke
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
            <tbody v-else>
              <tr>
                <td colspan="4" class="fm-empty">No students found in this class.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>

    <!-- Psychomotor Domain -->
    <section id="psychomotor" class="fm-card">
      <div class="fm-card-head fm-head-row">
        <div>
          <h2 class="fm-card-title">Psychomotor Domain</h2>
          <p class="fm-card-desc">Rate each student from 5 (Excellent) to 1 (Poor). Ratings appear on the report card.</p>
        </div>
        <button class="fm-btn fm-btn-primary" @click="saveAllPsychomotor" :disabled="savingPsychomotor || !students.length">
          <Loader2 v-if="savingPsychomotor" class="w-4 h-4 animate-spin" />
          <Save v-else class="w-4 h-4" />
          {{ savingPsychomotor ? 'Saving...' : 'Save Psychomotor' }}
        </button>
      </div>

      <div v-if="loading" class="fm-empty">
        <Loader2 class="w-8 h-8 animate-spin fm-stat-icon" />
      </div>
      <div v-else-if="!students.length" class="fm-empty">No students found in this class.</div>

      <template v-else>
        <!-- Desktop: matrix -->
        <div class="fm-table-wrap fm-desktop-block">
          <table class="fm-table">
            <thead>
              <tr>
                <th>Student</th>
                <th v-for="skill in psychomotorSkills" :key="skill.key" class="fm-cell-center">{{ skill.label }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="st in students" :key="st.studentId">
                <td>
                  <p class="fm-name">{{ st.lastName }} {{ st.firstName }}</p>
                  <p class="fm-id">{{ st.studentId }}</p>
                </td>
                <td v-for="skill in psychomotorSkills" :key="skill.key" class="fm-cell-center">
                  <select v-model.number="st.psychomotor[skill.key]" class="fm-select fm-select-compact" :aria-label="skill.label">
                    <option value="">—</option>
                    <option v-for="opt in psychomotorScale" :key="opt.value" :value="opt.value">{{ opt.value }}</option>
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Mobile: one card per student -->
        <div class="fm-mobile-list">
          <article v-for="st in students" :key="st.studentId" class="fm-student-card">
            <div class="fm-student-head">
              <div class="min-w-0">
                <p class="fm-name truncate">{{ st.lastName }} {{ st.firstName }}</p>
                <p class="fm-id">{{ psychomotorFilledCount(st) }} of {{ psychomotorSkills.length }} rated</p>
              </div>
            </div>
            <div class="fm-psy-rows">
              <div v-for="skill in psychomotorSkills" :key="skill.key" class="fm-psy-row">
                <label class="fm-label" :for="`psy-${st.studentId}-${skill.key}`">{{ skill.label }}</label>
                <select :id="`psy-${st.studentId}-${skill.key}`" v-model.number="st.psychomotor[skill.key]" class="fm-select fm-select-compact">
                  <option value="">Not rated</option>
                  <option v-for="opt in psychomotorScale" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                </select>
              </div>
            </div>
          </article>
        </div>
      </template>
    </section>

    <!-- Mobile sticky save (remarks) -->
    <div class="fm-sticky-bar">
      <button class="fm-btn fm-btn-primary fm-btn-block" @click="saveAllRemarks" :disabled="saving">
        <Loader2 v-if="saving" class="w-4 h-4 animate-spin" />
        <Save v-else class="w-4 h-4" />
        {{ saving ? 'Saving Remarks...' : 'Save All Remarks' }}
      </button>
    </div>

    <!-- Mobile spacer for sticky bar -->
    <div class="fm-mobile-spacer"></div>

    <!-- Add Student Modal -->
    <transition name="fade">
      <div v-if="showAddModal" class="fm-modal-overlay">
        <div class="fm-modal-backdrop" @click="showAddModal = false"></div>
        <div class="fm-modal fade-in">
          <div class="fm-modal-head">
            <h2 class="fm-modal-title">Register New Student</h2>
            <button class="fm-btn fm-btn-icon" @click="showAddModal = false" aria-label="Close">
              <X class="w-4 h-4" />
            </button>
          </div>

          <div class="fm-form">
            <div class="fm-grid-2">
              <div class="fm-field">
                <label class="fm-label" for="add-first">First name</label>
                <input id="add-first" v-model="newStudent.firstName" type="text" class="fm-input" placeholder="e.g. John" />
              </div>
              <div class="fm-field">
                <label class="fm-label" for="add-last">Last name</label>
                <input id="add-last" v-model="newStudent.lastName" type="text" class="fm-input" placeholder="e.g. Doe" />
              </div>
            </div>

            <div class="fm-grid-2">
              <div class="fm-field">
                <label class="fm-label" for="add-gender">Gender</label>
                <select id="add-gender" v-model="newStudent.gender" class="fm-select">
                  <option>Male</option>
                  <option>Female</option>
                </select>
              </div>
              <div v-if="isSSS" class="fm-field">
                <label class="fm-label" for="add-stream">Stream</label>
                <select id="add-stream" v-model="newStudent.stream" class="fm-select">
                  <option value="">Select stream</option>
                  <option value="Science">Science</option>
                  <option value="Art">Art</option>
                  <option value="Commercial">Commercial</option>
                </select>
              </div>
            </div>

            <div class="fm-field">
              <label class="fm-label">Subjects assigned</label>
              <StudentSubjectPicker
                v-model="newStudent.subjectIds"
                :subjects="allSubjects"
                :classLevel="classLevel"
              />
            </div>

            <div class="fm-field">
              <label class="fm-label" for="add-email">Parent email (optional)</label>
              <input id="add-email" v-model="newStudent.parentEmail" type="email" class="fm-input" placeholder="guardian@example.com" />
            </div>

            <div class="fm-modal-actions">
              <button class="fm-btn fm-btn-secondary fm-btn-block" @click="showAddModal = false">Cancel</button>
              <button class="fm-btn fm-btn-primary fm-btn-block" @click="handleAddStudent">Enroll Student</button>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <!-- Edit Student Modal -->
    <transition name="fade">
      <div v-if="showEditModal" class="fm-modal-overlay">
        <div class="fm-modal-backdrop" @click="showEditModal = false"></div>
        <div class="fm-modal fade-in">
          <div class="fm-modal-head">
            <h2 class="fm-modal-title">Edit Student Record</h2>
            <button class="fm-btn fm-btn-icon" @click="showEditModal = false; editingStudent = null" aria-label="Close">
              <X class="w-4 h-4" />
            </button>
          </div>

          <div class="fm-form">
            <div class="fm-grid-2">
              <div class="fm-field">
                <label class="fm-label" for="edit-first">First name</label>
                <input id="edit-first" v-model="editedStudent.firstName" type="text" class="fm-input" />
              </div>
              <div class="fm-field">
                <label class="fm-label" for="edit-last">Last name</label>
                <input id="edit-last" v-model="editedStudent.lastName" type="text" class="fm-input" />
              </div>
            </div>

            <div class="fm-grid-2">
              <div class="fm-field">
                <label class="fm-label" for="edit-gender">Gender</label>
                <select id="edit-gender" v-model="editedStudent.gender" class="fm-select">
                  <option>Male</option>
                  <option>Female</option>
                </select>
              </div>
              <div v-if="isSSS" class="fm-field">
                <label class="fm-label" for="edit-stream">Stream</label>
                <select id="edit-stream" v-model="editedStudent.stream" class="fm-select">
                  <option value="">Select stream</option>
                  <option value="Science">Science</option>
                  <option value="Art">Art</option>
                  <option value="Commercial">Commercial</option>
                </select>
              </div>
            </div>

            <div class="fm-field">
              <label class="fm-label">Subjects assigned</label>
              <StudentSubjectPicker
                v-model="editedStudent.subjectIds"
                :subjects="allSubjects"
                :classLevel="classLevel"
              />
            </div>

            <div class="fm-field">
              <label class="fm-label" for="edit-email">Parent email (optional)</label>
              <input id="edit-email" v-model="editedStudent.parentEmail" type="email" class="fm-input" placeholder="guardian@example.com" />
            </div>

            <div class="fm-modal-actions">
              <button class="fm-btn fm-btn-secondary fm-btn-block" @click="showEditModal = false; editingStudent = null">Cancel</button>
              <button class="fm-btn fm-btn-primary fm-btn-block" @click="handleUpdateStudent">Save Changes</button>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <!-- Class Subject Enrollment Matrix Modal -->
    <ClassSubjectEnrollmentModal
      :show="showEnrollmentMatrixModal"
      :class-id="classId"
      :class-name="className"
      :class-level="classLevel"
      :students="students"
      :subjects="allSubjects"
      @close="showEnrollmentMatrixModal = false"
      @updated="fetchStudents"
    />

    <!-- Subject Management Modal -->
    <SubjectManagementModal 
      :show="showSubjectModal" 
      apiEndpoint="/api/teacher/subjects" 
      @close="showSubjectModal = false" 
    />
  </div>
</template>

<style scoped>
.fm-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* Cards */
.fm-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
}
.fm-card-head {
  padding: 16px;
  border-bottom: 1px solid #e2e8f0;
}
.fm-head-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.fm-head-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.fm-card-title {
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
}
.fm-card-desc {
  font-size: 12px;
  color: #64748b;
  margin-top: 2px;
}

/* Alerts */
.fm-alert {
  padding: 12px 14px;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid transparent;
}
.fm-alert-success { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }
.fm-alert-error { background: #fef2f2; border-color: #fecaca; color: #b91c1c; }
.fm-alert-info { background: #eff6ff; border-color: #bfdbfe; color: #1d4ed8; }

/* Toolbar */
.fm-toolbar {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
}
.fm-toolbar-title {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.fm-title {
  font-size: 18px;
  font-weight: 700;
  color: #0f172a;
  line-height: 1.2;
}
.fm-subtitle {
  font-size: 12px;
  color: #64748b;
  margin-top: 2px;
}
.fm-toolbar-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 8px;
}
@media (min-width: 1024px) {
  .fm-toolbar {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}

/* Form controls */
.fm-field { display: flex; flex-direction: column; gap: 6px; }
.fm-field-inline { display: flex; flex-direction: column; gap: 4px; }
.fm-label {
  font-size: 12px;
  font-weight: 600;
  color: #475569;
}
.fm-input,
.fm-select,
.fm-textarea {
  width: 100%;
  padding: 10px 12px;
  background: #ffffff;
  border: 1px solid #cbd5e1;
  border-radius: 8px;
  font-size: 15px;
  color: #0f172a;
  outline: none;
  min-height: 42px;
}
.fm-textarea {
  min-height: 0;
  resize: vertical;
  line-height: 1.5;
}
.fm-input:focus,
.fm-select:focus,
.fm-textarea:focus {
  border-color: #0369a1;
  box-shadow: 0 0 0 3px rgba(3, 105, 161, 0.15);
}
.fm-select-compact { width: 100%; }
@media (min-width: 640px) {
  .fm-select-compact {
    width: 60px;
    padding: 6px 4px;
    text-align: center;
  }
}

/* Buttons */
.fm-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 10px 14px;
  border-radius: 8px;
  border: 1px solid transparent;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  min-height: 42px;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.fm-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.fm-btn-block { width: 100%; }
.fm-btn-primary { background: #0369a1; color: #ffffff; }
.fm-btn-primary:hover:not(:disabled) { background: #075985; }
.fm-btn-secondary { background: #ffffff; border-color: #cbd5e1; color: #334155; }
.fm-btn-secondary:hover:not(:disabled) { background: #f8fafc; }
.fm-btn-success { background: #15803d; color: #ffffff; }
.fm-btn-success:hover:not(:disabled) { background: #166534; }
.fm-btn-danger { background: #ffffff; border-color: #fecaca; color: #b91c1c; }
.fm-btn-danger:hover:not(:disabled) { background: #fef2f2; }
.fm-btn-icon {
  width: 42px;
  min-width: 42px;
  padding: 0;
  background: #ffffff;
  border-color: #cbd5e1;
  color: #334155;
}
.fm-btn-icon:hover:not(:disabled) { background: #f8fafc; }
.fm-btn-icon-danger { border-color: #fecaca; color: #b91c1c; }
.fm-btn-icon-danger:hover:not(:disabled) { background: #fef2f2; }

/* Stats */
.fm-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}
.fm-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 14px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
}
.fm-stat-icon { color: #0369a1; flex: none; }
.fm-stat-label { font-size: 12px; font-weight: 600; color: #64748b; }
.fm-stat-value { font-size: 20px; font-weight: 700; color: #0f172a; line-height: 1.1; }

/* Overflow actions menu */
.fm-menu-wrap { position: relative; }
.fm-menu-scrim { position: fixed; inset: 0; z-index: 40; }
.fm-menu {
  position: absolute;
  /* On mobile the "More" button wraps to the left edge, so anchor the menu
     to the left to keep it fully on-screen (right:0 would push it off the
     left edge and get clipped by body's overflow-x:hidden). */
  left: 0;
  top: calc(100% + 6px);
  z-index: 50;
  min-width: 210px;
  padding: 6px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.fm-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 42px;
  padding: 8px 12px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: #334155;
  font-size: 13px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
.fm-menu-item:hover { background: #f1f5f9; }

/* On desktop the actions sit at the right of the toolbar, so open the
   menu from the right edge to keep it inside the viewport. */
@media (min-width: 1024px) {
  .fm-menu {
    left: auto;
    right: 0;
  }
}

/* Empty / loading */
.fm-empty {
  padding: 48px 16px;
  text-align: center;
  color: #64748b;
  font-size: 14px;
}
.fm-empty > svg { margin: 0 auto; }

/* Student rows */
.fm-student-id { display: flex; align-items: center; gap: 10px; min-width: 0; }
.fm-avatar {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #f1f5f9;
  color: #334155;
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}
.fm-name { font-size: 14px; font-weight: 700; color: #0f172a; }
.fm-id { font-size: 11px; color: #64748b; }

.fm-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  border: 1px solid transparent;
  white-space: nowrap;
}
.fm-badge-published { background: #f0fdf4; border-color: #bbf7d0; color: #166534; }
.fm-badge-draft { background: #fffbeb; border-color: #fde68a; color: #92400e; }
.fm-badge-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }

.fm-presets { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.fm-preset {
  padding: 6px 10px;
  border-radius: 999px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #334155;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.fm-preset:hover { background: #f1f5f9; }

/* Mobile student cards */
.fm-mobile-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
}
.fm-student-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #ffffff;
}
.fm-student-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.fm-row-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.fm-row-actions .fm-btn { flex: 1 1 auto; }
.fm-row-actions .fm-btn-icon { flex: 0 0 auto; }

/* Anchor target for the psychomotor shortcut */
#psychomotor { scroll-margin-top: 76px; }

/* Psychomotor mobile rows */
.fm-psy-rows { display: flex; flex-direction: column; gap: 10px; }
.fm-psy-row { display: flex; flex-direction: column; gap: 6px; }

/* Desktop table */
.fm-table-wrap { overflow-x: auto; }
.fm-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}
.fm-table th {
  padding: 12px 16px;
  background: #f8fafc;
  border-bottom: 1px solid #e2e8f0;
  font-size: 12px;
  font-weight: 600;
  color: #475569;
  white-space: nowrap;
}
.fm-table td {
  padding: 12px 16px;
  border-bottom: 1px solid #f1f5f9;
  vertical-align: middle;
}
.fm-table tbody tr:last-child td { border-bottom: 0; }
.fm-cell-center { text-align: center; }
.fm-cell-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  flex-wrap: wrap;
}

/* Responsive visibility */
.fm-desktop-only { display: none; }
.fm-desktop-block { display: none; }
@media (min-width: 640px) {
  .fm-desktop-only { display: inline-flex; }
  .fm-desktop-block { display: block; }
  .fm-mobile-list { display: none; }
  .fm-sticky-bar { display: none; }
  .fm-mobile-spacer { display: none; }
}

/* Mobile sticky save bar */
.fm-sticky-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 64px;
  z-index: 40;
  padding: 12px;
  background: rgba(255, 255, 255, 0.97);
  border-top: 1px solid #e2e8f0;
}
.fm-mobile-spacer { height: 112px; }

/* Modals */
.fm-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 12px;
  overflow-y: auto;
}
@media (min-width: 640px) {
  .fm-modal-overlay { align-items: center; padding: 16px; }
}
.fm-modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(2, 6, 23, 0.7);
}
.fm-modal {
  position: relative;
  z-index: 10;
  width: 100%;
  max-width: 560px;
  margin: auto;
  max-height: 88vh;
  overflow-y: auto;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  padding: 20px;
}
.fm-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 14px;
  margin-bottom: 16px;
  border-bottom: 1px solid #e2e8f0;
}
.fm-modal-title { font-size: 17px; font-weight: 700; color: #0f172a; }
.fm-form { display: flex; flex-direction: column; gap: 16px; }
.fm-grid-2 { display: grid; grid-template-columns: 1fr; gap: 14px; }
@media (min-width: 640px) {
  .fm-grid-2 { grid-template-columns: 1fr 1fr; }
}
.fm-modal-actions { display: flex; flex-direction: column; gap: 10px; padding-top: 4px; }
@media (min-width: 640px) {
  .fm-modal-actions { flex-direction: row; }
  .fm-modal-actions .fm-btn { flex: 1; }
}

/* Prevent iOS zoom when focusing inputs */
@media (max-width: 639px) {
  .fm-input,
  .fm-select,
  .fm-textarea { font-size: 16px; }
}
</style>
