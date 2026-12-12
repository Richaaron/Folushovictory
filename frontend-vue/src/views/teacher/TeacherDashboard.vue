<script setup lang="ts">
import { ref, onMounted, computed } from 'vue'
import { useRouter } from 'vue-router'
import {
  BookOpen,
  ArrowRight,
  Loader2,
  Lock,
  Users,
  Award
} from 'lucide-vue-next'
import { useAuthStore } from '../../stores/authStore'
import api from '../../services/api'

const authStore = useAuthStore()
const router = useRouter()

const assignments = ref<any[]>([])
const formClasses = ref<any[]>([])
const loading = ref(true)
const currentSession = ref('')
const currentTerm = ref('First')

const roleDescription = computed(() => {
  const isForm = formClasses.value.length > 0
  const isSubject = assignments.value.length > 0
  if (isForm && isSubject) return 'Form & Subject Teacher'
  if (isForm) return 'Form Teacher'
  if (isSubject) return 'Subject Teacher'
  return 'Faculty Portal'
})

const totalFormStudents = computed(() =>
  formClasses.value.reduce((acc, c) => acc + (c.studentIds?.length || 0), 0)
)

const fetchData = async () => {
  loading.value = true
  try {
    const [assignResp, formResp, schoolResp] = await Promise.all([
      api.get('/api/teacher/assignments'),
      api.get('/api/teacher/form-classes'),
      api.get('/api/config/school')
    ])

    const enrichedAssignments = (assignResp.data.assignments || []).map((a: any) => ({
      ...a,
      isPrimary: (a.level || '').toLowerCase().includes('primary') || (a.className || '').toLowerCase().includes('primary'),
      isNursery: (a.level || '').toLowerCase().includes('nur') || (a.className || '').toLowerCase().includes('nur')
    }))

    const uniqueAssignments = new Map()
    for (const a of enrichedAssignments) {
      const key = `${a.classId}-${a.subjectId}`
      if (!uniqueAssignments.has(key)) {
        uniqueAssignments.set(key, a)
      }
    }
    assignments.value = Array.from(uniqueAssignments.values())
    formClasses.value = formResp.data.classes || []

    if (schoolResp.data) {
      currentSession.value = schoolResp.data.currentSession || ''
      currentTerm.value = schoolResp.data.currentTerm || 'First'
    }
  } catch (err) {
    console.error('Error fetching teacher data:', err)
  } finally {
    loading.value = false
  }
}

onMounted(fetchData)
</script>

<template>
  <div class="fm-page">

    <!-- Header -->
    <div class="fm-card fm-header">
      <div class="fm-header-main">
        <div>
          <h1 class="fm-title">Welcome, {{ authStore.user?.displayName || 'Educator' }}</h1>
          <p class="fm-sub">{{ roleDescription }}</p>
        </div>
        <div class="fm-header-actions">
          <span v-if="currentSession" class="fm-badge">{{ currentSession }} · {{ currentTerm }} Term</span>
          <router-link to="/teacher/settings" class="fm-btn fm-btn-secondary">
            <Lock class="fm-icon" />
            <span>Settings</span>
          </router-link>
        </div>
      </div>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="fm-loading">
      <Loader2 class="fm-spinner" />
    </div>

    <template v-else>

      <!-- Summary -->
      <div class="fm-stats">
        <div class="fm-stat">
          <p class="fm-stat-label">Form Classes</p>
          <p class="fm-stat-value">{{ formClasses.length }}</p>
          <p class="fm-stat-hint">Classes you lead</p>
        </div>
        <div class="fm-stat">
          <p class="fm-stat-label">Learners</p>
          <p class="fm-stat-value">{{ totalFormStudents }}</p>
          <p class="fm-stat-hint">In your form classes</p>
        </div>
        <div class="fm-stat">
          <p class="fm-stat-label">Subject Allocations</p>
          <p class="fm-stat-value">{{ assignments.length }}</p>
          <p class="fm-stat-hint">Subjects for mark entry</p>
        </div>
      </div>

      <!-- Form Classes (primary) -->
      <section v-if="formClasses.length > 0" class="fm-card fm-section">
        <div class="fm-section-head">
          <div class="fm-section-title">
            <Award class="fm-icon" />
            <h2>My Form Classes</h2>
          </div>
          <span class="fm-count">{{ formClasses.length }} {{ formClasses.length === 1 ? 'Class' : 'Classes' }}</span>
        </div>

        <div class="fm-grid">
          <button
            v-for="cls in formClasses"
            :key="cls.id"
            type="button"
            class="fm-class-card"
            @click="router.push({ name: 'teacher-form-class', params: { classId: cls.id }, query: { className: cls.name } })"
          >
            <div>
              <p class="fm-class-name">{{ cls.name }}</p>
              <p class="fm-class-meta">{{ cls.studentIds?.length || 0 }} students enrolled</p>
            </div>
            <ArrowRight class="fm-icon" />
          </button>
        </div>
      </section>

      <!-- Subject Allocations (secondary) -->
      <section v-if="assignments.length > 0" class="fm-card fm-section">
        <div class="fm-section-head">
          <div class="fm-section-title">
            <BookOpen class="fm-icon" />
            <h2>Score Entry</h2>
          </div>
          <span class="fm-count">{{ assignments.length }} Subject{{ assignments.length === 1 ? '' : 's' }}</span>
        </div>

        <div class="fm-grid">
          <div
            v-for="item in assignments"
            :key="item.id"
            class="fm-subject-card"
          >
            <div class="fm-subject-top">
              <span class="fm-tag">{{ item.className }}</span>
              <span v-if="item.isNursery" class="fm-tag fm-tag-gold">Nursery</span>
              <span v-else-if="item.isPrimary" class="fm-tag fm-tag-green">Primary</span>
            </div>
            <p class="fm-subject-name">{{ item.subjectName }}</p>
            <button
              type="button"
              class="fm-btn fm-btn-primary fm-btn-block"
              @click="router.push({
                name: 'teacher-scores',
                params: { id: item.id },
                query: {
                  classId: item.classId,
                  subjectId: item.subjectId,
                  className: item.className,
                  subjectName: item.subjectName,
                  isPrimary: item.isPrimary ? 'true' : 'false',
                  session: currentSession,
                  term: currentTerm
                }
              })"
            >
              <span>Enter Scores</span>
              <ArrowRight class="fm-icon" />
            </button>
          </div>
        </div>
      </section>

      <!-- Empty state -->
      <div v-if="formClasses.length === 0 && assignments.length === 0" class="fm-card fm-empty">
        <Users class="fm-empty-icon" />
        <p class="fm-empty-title">Nothing assigned yet</p>
        <p class="fm-empty-text">You have no form classes or subject allocations. Please contact school administration.</p>
      </div>

    </template>

  </div>
</template>

<style scoped>
.fm-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.fm-card {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 16px;
}

/* ── Header ───────────────────────────────────────────── */
.fm-header-main {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.fm-title {
  font-size: 20px;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}
.fm-sub {
  font-size: 13px;
  color: #64748b;
  margin: 2px 0 0;
}
.fm-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.fm-badge {
  font-size: 12px;
  font-weight: 600;
  color: #334155;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
  padding: 5px 12px;
  white-space: nowrap;
}
.fm-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}

/* ── Buttons ──────────────────────────────────────────── */
.fm-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 42px;
  padding: 0 14px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 600;
  border: 1px solid transparent;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
  text-decoration: none;
}
.fm-btn-primary {
  background: #0369a1;
  color: #ffffff;
}
.fm-btn-primary:hover {
  background: #075985;
}
.fm-btn-secondary {
  background: #ffffff;
  border-color: #cbd5e1;
  color: #334155;
}
.fm-btn-secondary:hover {
  background: #f8fafc;
}
.fm-btn-block {
  width: 100%;
  margin-top: 12px;
}

/* ── Loading ──────────────────────────────────────────── */
.fm-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 220px;
}
.fm-spinner {
  width: 28px;
  height: 28px;
  color: #0369a1;
  animation: fm-spin 1s linear infinite;
}
@keyframes fm-spin {
  to { transform: rotate(360deg); }
}

/* ── Stats ────────────────────────────────────────────── */
.fm-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}
.fm-stat {
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  padding: 14px 16px;
}
.fm-stat-label {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
  margin: 0;
}
.fm-stat-value {
  font-size: 24px;
  font-weight: 700;
  color: #0f172a;
  margin: 4px 0 2px;
}
.fm-stat-hint {
  font-size: 12px;
  color: #94a3b8;
  margin: 0;
}

/* ── Sections ─────────────────────────────────────────── */
.fm-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.fm-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid #e2e8f0;
}
.fm-section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #0369a1;
}
.fm-section-title h2 {
  font-size: 15px;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}
.fm-count {
  font-size: 12px;
  font-weight: 600;
  color: #475569;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 999px;
  padding: 3px 10px;
  white-space: nowrap;
}

/* ── Grids & cards ────────────────────────────────────── */
.fm-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 12px;
}
.fm-class-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  text-align: left;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 14px 16px;
  cursor: pointer;
  color: #0369a1;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}
.fm-class-card:hover {
  background: #f0f9ff;
  border-color: #bae6fd;
}
.fm-class-name {
  font-size: 14px;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}
.fm-class-meta {
  font-size: 12px;
  color: #64748b;
  margin: 2px 0 0;
}

.fm-subject-card {
  display: flex;
  flex-direction: column;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  padding: 14px 16px;
}
.fm-subject-top {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
}
.fm-tag {
  font-size: 11px;
  font-weight: 600;
  color: #475569;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 2px 8px;
}
.fm-tag-gold {
  color: #92400e;
  background: #fef3c7;
  border-color: #fde68a;
}
.fm-tag-green {
  color: #047857;
  background: #ecfdf5;
  border-color: #a7f3d0;
}
.fm-subject-name {
  font-size: 14px;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}

/* ── Empty ────────────────────────────────────────────── */
.fm-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
  padding: 40px 16px;
}
.fm-empty-icon {
  width: 32px;
  height: 32px;
  color: #94a3b8;
}
.fm-empty-title {
  font-size: 14px;
  font-weight: 700;
  color: #0f172a;
  margin: 0;
}
.fm-empty-text {
  font-size: 13px;
  color: #64748b;
  margin: 0;
  max-width: 360px;
}

/* ── Responsive ───────────────────────────────────────── */
@media (max-width: 639px) {
  .fm-stats {
    grid-template-columns: 1fr;
  }
  .fm-grid {
    grid-template-columns: 1fr;
  }
  .fm-header-main {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
