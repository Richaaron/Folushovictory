<script setup lang="ts">
import { ref, onMounted, computed, defineAsyncComponent } from 'vue'
import { useRoute } from 'vue-router'
import {
  ArrowLeft,
  Loader2,
  AlertCircle,
  Lock,
  Award,
  TrendingUp,
  Star,
  Calendar,
  Users,
  Printer
} from 'lucide-vue-next'
import api from '../../services/api'

// Lazily loaded so Babylon.js only ships when the 3D radar is actually shown.
const BabylonRadarChart = defineAsyncComponent(() => import('../../components/analytics/BabylonRadarChart.vue'))

const route = useRoute()
const studentId = route.params.studentId as string
const session = ref(String(route.query.session || '').trim())
const term = ref(String(route.query.term || '').trim())

const data = ref<any>(null)
const loading = ref(true)
const error = ref('')
const previewMode = computed(() => String(route.query.preview || '').toLowerCase() === 'true')

const collectStyles = () => {
  let css = Array.from(document.querySelectorAll('style'))
    .map((s) => s.textContent || '')
    .join('\n')
  try {
    for (const sheet of Array.from(document.styleSheets)) {
      try {
        for (const rule of Array.from(sheet.cssRules || [])) {
          css += rule.cssText + '\n'
        }
      } catch (e) {
        // Cross-origin stylesheet – skip
      }
    }
  } catch (e) {
    // ignore
  }
  return css
}

// Print through an isolated document so the app's full-height wrappers and the
// mobile `#app` media-query overrides cannot stretch the report to a second page.
const printReport = () => {
  const card = document.querySelector('.report-card') as HTMLElement | null
  if (!card) return

  const clone = card.cloneNode(true) as HTMLElement
  clone.querySelectorAll('.no-print').forEach((n) => n.remove())

  const styles = collectStyles()
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>Student Report Card</title>
<style>
${styles}

/* ── Isolated print sheet: exactly one page per student ── */
@page { size: A4 portrait; margin: 5mm; }
html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
.no-print { display: none !important; }
.report-card {
  display: block !important;
  width: 200mm !important;
  max-width: 200mm !important;
  min-height: 0 !important;
  height: auto !important;
  margin: 0 auto !important;
  padding: 4px 6px !important;
  border: 0 !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  overflow: visible !important;
  transform: none !important;
  zoom: 0.9 !important;
  page-break-after: auto !important;
  break-after: auto !important;
  page-break-inside: avoid !important;
  break-inside: avoid !important;
}
/* Hide decorative sections to guarantee a single-page report */
.preview-banner, .cumulative-section, .performance-summary,
.watermark-logo, .school-contact, .report-footer {
  display: none !important;
}
/* Neutralize the mobile-only layout so the report keeps its desktop, compact form */
.remarks-section { display: flex !important; flex-direction: row !important; gap: 14px !important; }
.remark-box { flex: 1 1 0 !important; width: auto !important; }
.table-frame { overflow: visible !important; }
.table-frame table { width: 100% !important; min-width: 0 !important; }
.table-frame thead th {
  background: #fff !important;
  color: #111 !important;
  border-bottom: 1px solid #64748b !important;
}
* {
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}
</style>
</head>
<body>
${clone.outerHTML}
<script>
  setTimeout(function () {
    window.focus();
    window.print();
    window.onafterprint = function () { window.close(); };
  }, 600);
<\/script>
</body>
</html>`

  const popup = window.open('', '_blank', 'width=900,height=700')
  if (popup) {
    popup.document.open()
    popup.document.write(html)
    popup.document.close()
    return
  }

  // Fallback when the popup is blocked: render into a hidden iframe.
  let iframe = document.getElementById('report-print-iframe') as HTMLIFrameElement | null
  if (!iframe) {
    iframe = document.createElement('iframe')
    iframe.id = 'report-print-iframe'
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = '0'
    document.body.appendChild(iframe)
  }
  const doc = iframe.contentWindow?.document || iframe.contentDocument
  if (doc) {
    doc.open()
    doc.write(html)
    doc.close()
  }
}

const fetchData = async () => {
  loading.value = true
  error.value = ''

  try {
    if (!session.value || !term.value) {
      const schoolResp = await api.get('/api/config/school')
      if (!session.value && schoolResp.data?.currentSession) {
        session.value = String(schoolResp.data.currentSession || '').trim()
      }
      if (!term.value && schoolResp.data?.currentTerm) {
        term.value = String(schoolResp.data.currentTerm || '').trim()
      }
    }
    if (!session.value || !term.value) {
      throw new Error('Missing session or term for report card')
    }
    const resp = await api.get(`/api/results/student/${studentId}/report`, {
      params: { session: session.value, term: term.value }
    })
    data.value = resp.data
  } catch (err: any) {
    error.value = err.response?.data?.error || err.message || 'Failed to load report card.'
  } finally {
    loading.value = false
  }
}


const getGradeColor = (grade: string) => {
  if (!grade) return 'grade-neutral'
  if (grade === 'F') return 'grade-danger'
  if (['A', 'A+', 'A-'].includes(grade)) return 'grade-excellent'
  if (['B', 'B+', 'B-'].includes(grade)) return 'grade-strong'
  if (['C', 'C+', 'C-'].includes(grade)) return 'grade-fair'
  return 'grade-neutral'
}

const getPositionSuffix = (pos: number) => {
  if (!pos) return 'N/A'
  const tens = pos % 100
  if (tens >= 11 && tens <= 13) return `${pos}th`
  if (pos % 10 === 1) return `${pos}st`
  if (pos % 10 === 2) return `${pos}nd`
  if (pos % 10 === 3) return `${pos}rd`
  return `${pos}th`
}

const schoolWebsite = computed(() => data.value?.school?.website?.replace(/^https?:\/\//, '') || '')
const formTeacherName = computed(() => data.value?.formTeacher?.displayName || `${data.value?.class?.name || 'Class'} Form Teacher`)
const subjectRows = computed(() => data.value?.result?.perSubject || [])

const psychomotorScaleLabels: Record<number, string> = { 5: 'Excellent', 4: 'Very Good', 3: 'Good', 2: 'Fair', 1: 'Poor' }
const psychomotorRows = computed(() => {
  const skills = data.value?.psychomotorSkills || []
  const ratings = data.value?.psychomotor || {}
  return skills
    .filter((skill: any) => {
      const value = ratings[skill.key]
      return value !== undefined && value !== null && value !== ''
    })
    .map((skill: any) => ({
      key: skill.key,
      label: skill.label,
      value: Number(ratings[skill.key]),
      scale: psychomotorScaleLabels[Number(ratings[skill.key])] || ''
    }))
})

// 3D radar data: one axis per subject, using the subject total score.
const radarItems = computed(() =>
  subjectRows.value.map((sub: any) => ({
    label: sub.subjectName,
    value: Number(sub.total) || 0
  }))
)
const isNurseryClass = computed(() => {
  const classLabel = `${data.value?.class?.level || ''} ${data.value?.class?.name || ''}`.toUpperCase()
  return classLabel.includes('NURSERY') || classLabel.includes('PRE-NUR')
})
const positionBasedClass = computed(() => {
  const classLabel = `${data.value?.class?.level || ''} ${data.value?.class?.name || ''}`.toUpperCase()
  if (classLabel.includes('SSS') || classLabel.includes('PRE-NURSERY') || classLabel.includes('PRE NURSERY') || classLabel.includes('PRE_NURSERY')) {
    return false
  }
  return classLabel.includes('NURSERY') || classLabel.includes('PRIMARY') || classLabel.includes('PRY') || classLabel.includes('JSS')
})
const overallGrade = computed(() => {
  if (data.value?.result?.overallGrade) return data.value.result.overallGrade
  const average = Number(data.value?.result?.average || 0)
  if (average >= 80) return 'A'
  if (average >= 70) return 'B'
  if (average >= 60) return 'C'
  if (average >= 50) return 'D'
  if (average >= 40) return 'E'
  if (average > 0) return 'F'
  return 'N/A'
})

onMounted(fetchData)
</script>

<template>
  <div class="mx-auto max-w-7xl space-y-6 p-4 fade-in report-screen">
    <!-- Action Bar -->
    <div class="no-print sticky top-0 z-50 flex items-center justify-between rounded-2xl border-2 border-[#BAE6FD] bg-white/95 p-4 shadow-md backdrop-blur-md">
      <button @click="$router.back()" class="flex items-center gap-2 text-sm font-black text-slate-800 transition-all hover:text-sky-700">
        <ArrowLeft class="h-5 w-5 text-sky-700" /> <span>Back</span>
      </button>

      <button
        v-if="data && (data.released || previewMode)"
        @click="printReport"
        class="flex items-center gap-2 rounded-xl bg-sky-700 px-5 py-2.5 text-xs font-black uppercase tracking-wider text-white hover:bg-sky-800 active:bg-sky-900 transition-all shadow-md"
      >
        <Printer class="h-4 w-4 text-white" /> <span>Save PDF / Print</span>
      </button>
    </div>

    <!-- 3D Subject Performance Radar (Babylon.js) — screen only, never printed -->
    <div
      v-if="data && !loading && radarItems.length"
      class="no-print rounded-3xl border border-slate-100 bg-white p-6 shadow-sm sm:p-8"
    >
      <div class="mb-6 flex items-baseline justify-between gap-3">
        <h3 class="text-xs font-black uppercase tracking-[0.2em] text-slate-400">Subject Performance Radar</h3>
        <span class="text-[11px] font-bold text-slate-400">Drag to rotate</span>
      </div>
      <BabylonRadarChart :items="radarItems" :height="380" />
    </div>

    <!-- Loading State -->
    <div v-if="loading" class="flex h-96 items-center justify-center">
      <Loader2 class="h-16 w-16 animate-spin text-purple-500" />
    </div>

    <!-- Error State -->
    <div v-else-if="error" class="glass-card p-20 text-center">
      <AlertCircle class="mx-auto mb-6 h-20 w-20 text-red-400 opacity-30" />
      <h2 class="neon-heading mb-4 text-3xl text-white">Access Restricted</h2>
      <p class="mx-auto max-w-md text-gray-400">{{ error }}</p>
    </div>

    <!-- Locked State -->
    <div v-else-if="data && !data.released && !previewMode" class="glass-card p-20 text-center">
      <Lock class="mx-auto mb-6 h-20 w-20 text-purple-400 opacity-30" />
      <h2 class="neon-heading mb-4 text-3xl text-white">Result Not Released</h2>
      <p class="mx-auto max-w-md text-gray-400">This academic report has been compiled but is currently locked by the school administration.</p>
    </div>

    <!-- Report Card -->
    <article v-else-if="data" class="report-card">
      <!-- Background Watermark Logo -->
      <div class="watermark-logo">
        <img :src="data.school?.logoUrl || '/logo.png'" :alt="data.school?.name || 'School logo'" />
      </div>

      <!-- Top Neon Line -->
      <div class="report-top-line"></div>

      <!-- Header -->
      <header class="report-header">
        <div class="brand-panel">
          <div class="logo-mark">
            <img :src="data.school?.logoUrl || '/logo.png'" :alt="data.school?.name || 'School logo'" />
          </div>
          <div class="brand-copy">
            <p class="document-kicker">
              <Star class="inline h-3 w-3" /> Official Academic Report
            </p>
            <h1>{{ data.school?.name || 'School Name' }}</h1>
            <p class="motto">{{ data.school?.motto || 'Fountain of Knowledge' }}</p>
          </div>
        </div>

        <div class="term-panel">
          <Calendar class="mb-2 h-6 w-6" />
          <span>Academic Session</span>
          <strong>{{ data.session }}</strong>
          <small>{{ data.term }} Term</small>
        </div>
      </header>

      <!-- School Contact -->
      <section class="school-contact" aria-label="School contact information">
        <div v-if="data.school?.address" class="contact-item">
          <span class="contact-label">Address</span>
          <p>{{ data.school.address }}</p>
        </div>
        <div v-if="data.school?.phone" class="contact-item">
          <span class="contact-label">Phone</span>
          <p>{{ data.school.phone }}</p>
        </div>
        <div v-if="data.school?.email" class="contact-item">
          <span class="contact-label">Email</span>
          <p>{{ data.school.email }}</p>
        </div>
        <div v-if="schoolWebsite" class="contact-item">
          <span class="contact-label">Website</span>
          <p>{{ schoolWebsite }}</p>
        </div>
      </section>

      <!-- Preview Banner -->
      <div v-if="previewMode" class="preview-banner">
        <strong>Preview Mode:</strong> This report is not released yet, but you are viewing it as a teacher preview.
      </div>

      <!-- Student Info -->
      <section class="student-band">
        <div class="info-card">
          <span>Student Name</span>
          <strong>{{ data.student.lastName }} {{ data.student.firstName }}</strong>
        </div>
        <div class="info-card">
          <span>Student ID</span>
          <strong>{{ data.student.studentId }}</strong>
        </div>
        <div class="info-card">
          <span>Class</span>
          <strong>{{ data.class.name }} ({{ data.totalStudents || 'N/A' }} Students)</strong>
        </div>
        <div class="info-card">
          <span>Gender</span>
          <strong>{{ data.student.gender || 'N/A' }}</strong>
        </div>
        <div class="info-card">
          <span>Academic Session</span>
          <strong>{{ data.session || 'N/A' }}</strong>
        </div>
        <div class="info-card">
          <span>Term</span>
          <strong>{{ data.term ? data.term + ' Term' : 'N/A' }}</strong>
        </div>
      </section>

      <!-- Performance Summary -->
      <section class="performance-summary">
        <div class="stat-card stat-purple">
          <Award class="stat-icon" />
          <span>Total Scores</span>
          <strong>{{ data.result?.total ?? 'N/A' }}</strong>
        </div>
        <div class="stat-card stat-blue">
          <TrendingUp class="stat-icon" />
          <span>Average</span>
          <strong>{{ data.result?.average ?? 'N/A' }}%</strong>
        </div>
        <div class="stat-card stat-cyan">
          <Star class="stat-icon" />
          <span>{{ positionBasedClass ? 'Position' : 'Grade' }}</span>
          <strong>{{ positionBasedClass ? getPositionSuffix(data.result?.position) : overallGrade }}</strong>
        </div>
        <div class="stat-card stat-pink">
          <Users class="stat-icon" />
          <span>Total Students</span>
          <strong>{{ data.totalStudents || 'N/A' }}</strong>
        </div>
      </section>

      <!-- Academic Performance Table -->
      <section class="result-section">
        <div class="section-title">
          <span>Academic Performance</span>
          <strong>{{ data.term }} Term Results</strong>
        </div>

        <div class="table-frame hidden sm:block">
          <table>
            <thead>
              <tr>
                <th>Subject</th>
                <th>1st CA</th>
                <th>2nd CA</th>
                <th>Exam</th>
                <th>Total Scores</th>
                <th>Grade</th>
                <th>Remarks</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="sub in subjectRows" :key="sub.subjectId">
                <td class="subject-name">{{ sub.subjectName }}</td>
                <td>{{ sub.ca1 ?? '-' }}</td>
                <td>{{ sub.ca2 ?? '-' }}</td>
                <td>{{ sub.exam ?? '-' }}</td>
                <td class="total-cell">{{ sub.total ?? '-' }}</td>
                <td><span class="grade-badge" :class="getGradeColor(sub.grade)">{{ sub.grade || '-' }}</span></td>
                <td>{{ sub.remark || '-' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="space-y-3 sm:hidden">
          <article
            v-for="sub in subjectRows"
            :key="sub.subjectId"
            class="rounded-xl border border-white/10 bg-slate-950/40 p-3"
          >
            <div class="flex items-start justify-between gap-3">
              <h3 class="min-w-0 text-sm font-bold text-white">{{ sub.subjectName }}</h3>
              <span class="grade-badge shrink-0" :class="getGradeColor(sub.grade)">{{ sub.grade || '-' }}</span>
            </div>
            <dl class="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div v-if="!isNurseryClass" class="rounded-lg bg-white/5 p-2">
                <dt class="text-[9px] font-bold uppercase text-gray-400">1st CA</dt>
                <dd class="mt-1 font-black text-white">{{ sub.ca1 ?? '-' }}</dd>
              </div>
              <div v-if="!isNurseryClass" class="rounded-lg bg-white/5 p-2">
                <dt class="text-[9px] font-bold uppercase text-gray-400">2nd CA</dt>
                <dd class="mt-1 font-black text-white">{{ sub.ca2 ?? '-' }}</dd>
              </div>
              <div class="rounded-lg bg-white/5 p-2">
                <dt class="text-[9px] font-bold uppercase text-gray-400">Exam</dt>
                <dd class="mt-1 font-black text-white">{{ sub.exam ?? '-' }} / {{ sub.maxScore || 100 }}</dd>
              </div>
              <div class="rounded-lg bg-white/5 p-2">
                <dt class="text-[9px] font-bold uppercase text-gray-400">Total</dt>
                <dd class="mt-1 font-black text-white">{{ sub.total ?? '-' }} / {{ sub.maxScore || 100 }}</dd>
              </div>
            </dl>
            <p v-if="sub.remark" class="mt-3 break-words text-xs leading-relaxed text-gray-300">{{ sub.remark }}</p>
          </article>
        </div>
      </section>

      <!-- Psychomotor Domain (recorded by the form teacher) -->
      <section v-if="psychomotorRows.length" class="psychomotor-section">
        <div class="section-title">
          <span>Psychomotor Domain</span>
          <strong>Skills Assessment · 1–5</strong>
        </div>
        <div class="psychomotor-grid">
          <div v-for="row in psychomotorRows" :key="row.key" class="psychomotor-item">
            <span class="psychomotor-label">{{ row.label }}</span>
            <span class="psychomotor-value">{{ row.value }}</span>
            <span class="psychomotor-scale">{{ row.scale }}</span>
          </div>
        </div>
      </section>

      <!-- Cumulative Record -->
      <section v-if="data.cumulative" class="cumulative-section">
        <div class="section-title">
          <span>Cumulative Record</span>
          <strong>Session Progress</strong>
        </div>
        <div class="cumulative-grid">
          <div v-for="item in data.cumulative.previousTerms" :key="item.term" class="cumulative-card">
            <span>{{ item.term }} Term</span>
            <strong>{{ item.average }}%</strong>
            <small>Total: {{ item.total }}</small>
          </div>
          <div v-if="data.cumulative.sessionAverage" class="cumulative-card cumulative-highlight">
            <span>Session Average</span>
            <strong>{{ data.cumulative.sessionAverage }}%</strong>
            <small>Total: {{ data.cumulative.sessionTotal }}</small>
          </div>
        </div>
      </section>

      <!-- Remarks Section -->
      <section class="remarks-section">
        <div class="remark-box teacher-box">
          <span>Class Teacher's Remark</span>
          <p>{{ data.teacherRemark || 'Remark will be added by the class teacher.' }}</p>
          <div class="signature-area">
            <div v-if="data.formTeacher?.signatureUrl" class="signature-image">
              <img :src="data.formTeacher.signatureUrl" alt="Teacher signature" />
            </div>
            <div v-else class="signature-line"></div>
            <div class="teacher-name">{{ formTeacherName }}</div>
            <small>Class Teacher's Signature & Date</small>
          </div>
        </div>

        <div class="remark-box principal-box">
          <span>Principal's Remark</span>
          <p>{{ data.principalRemark || 'Highly commendable academic performance.' }}</p>
          <div class="signature-area">
            <div v-if="data.school?.principalSignatureUrl" class="signature-image">
              <img :src="data.school.principalSignatureUrl" alt="Principal signature" />
            </div>
            <div v-else class="signature-line"></div>
            <strong>{{ data.school?.principalName || 'Principal' }}</strong>
            <small>Principal's Signature & Stamp</small>
          </div>
        </div>
      </section>

      <!-- Footer -->
      <footer class="report-footer">
        <div class="footer-brand">
          <strong>{{ data.school?.name || 'School Name' }}</strong>
          <span>Academic Excellence</span>
        </div>
        <div class="footer-copy">
          <p>Generated on {{ new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) }}</p>
        </div>
      </footer>

      <!-- Bottom Neon Line -->
      <div class="report-bottom-line"></div>
    </article>
  </div>
</template>

<style scoped>
.report-card {
  position: relative;
  overflow: hidden;
  background: linear-gradient(135deg, #ffffff 0%, #f8fafc 100%);
  border: 2px solid #e2e8f0;
  border-radius: 24px;
  box-shadow: 0 24px 60px rgba(15, 23, 42, 0.12);
  color: #172033;
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif;
}

/* Apply Comic Sans to ALL text inside the report card */
.report-card *:not(svg):not(path) {
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', cursive !important;
}

/* Watermark Logo */
.watermark-logo {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%) rotate(-15deg);
  width: 60%;
  max-width: 500px;
  opacity: 0.04;
  pointer-events: none;
  z-index: 0;
}

.watermark-logo img {
  width: 100%;
  height: auto;
  filter: grayscale(100%);
}

/* Top & Bottom Neon Lines */
.report-top-line,
.report-bottom-line {
  height: 4px;
  background: linear-gradient(90deg, #a855f7, #3b82f6, #06b6d4, #a855f7);
  background-size: 200% 100%;
  animation: gradient-flow 4s ease infinite;
}

@keyframes gradient-flow {
  0%, 100% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
}

/* Header */
.report-header {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 1fr 260px;
  gap: 28px;
  padding: 40px 46px;
  background: transparent;
}

.brand-panel {
  display: flex;
  align-items: center;
  gap: 20px;
  min-width: 0;
}

.logo-mark {
  display: flex;
  width: 110px;
  height: 110px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  border: 3px solid rgba(168, 85, 247, 0.5);
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.95);
  backdrop-filter: blur(10px);
  overflow: hidden;
  box-shadow: 0 8px 24px rgba(168, 85, 247, 0.3);
}

.logo-mark img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  padding: 12px;
}

.brand-copy {
  min-width: 0;
}

.document-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #334155;
}

.brand-copy h1 {
  margin: 0;
  font-size: 42px;
  font-weight: 900;
  line-height: 1;
  text-transform: uppercase;
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif;
  color: #0f172a;
}

.motto {
  margin-top: 8px;
  font-size: 13px;
  font-weight: 600;
  color: #334155;
}

.term-panel {
  align-self: stretch;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 24px;
  border: 2px solid #64748b;
  border-radius: 16px;
  background: transparent;
  text-align: center;
  color: #0f172a;
}

.term-panel strong {
  margin: 8px 0;
  font-size: 30px;
  font-weight: 900;
  color: #0f172a;
}

.term-panel small {
  font-size: 16px;
  font-weight: 700;
  color: #334155;
}

.term-panel span {
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #475569;
}

/* School Contact */
.school-contact {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 1px;
  background: #e2e8f0;
  border-bottom: 3px solid #a855f7;
}

.contact-item {
  padding: 12px 16px;
  background: #ffffff;
}

.contact-label {
  display: block;
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #64748b;
  margin-bottom: 4px;
}

.contact-item p {
  margin: 0;
  font-size: 11px;
  font-weight: 700;
  color: #334155;
}

/* Preview Banner */
.preview-banner {
  margin: 16px 38px 0;
  padding: 12px 16px;
  border-radius: 12px;
  border: 2px solid #fbbf24;
  background: linear-gradient(135deg, rgba(251, 191, 36, 0.1), rgba(251, 191, 36, 0.05));
  font-size: 13px;
  font-weight: 600;
  color: #92400e;
}

/* Student Band */
.student-band {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  padding: 24px 38px 0;
}

.info-card {
  border: 2px solid #e2e8f0;
  border-radius: 16px;
  padding: 14px 16px;
  background: linear-gradient(135deg, #ffffff, #f8fafc);
}

.info-card span {
  display: block;
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #64748b;
}

.info-card strong {
  display: block;
  margin-top: 5px;
  color: #0f172a;
  font-size: 14px;
  font-weight: 900;
  text-transform: uppercase;
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif;
}

/* Performance Summary */
.performance-summary {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  padding: 20px 38px 0;
}

.stat-card {
  position: relative;
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  padding: 16px;
  background: #ffffff;
  border: 2px solid #e2e8f0;
  overflow: hidden;
}

.stat-card::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 4px;
}

.stat-purple::before {
  background: linear-gradient(90deg, #a855f7, #ec4899);
}

.stat-blue::before {
  background: linear-gradient(90deg, #3b82f6, #06b6d4);
}

.stat-cyan::before {
  background: linear-gradient(90deg, #06b6d4, #10b981);
}

.stat-pink::before {
  background: linear-gradient(90deg, #ec4899, #a855f7);
}

.stat-icon {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 1.5rem;
  height: 1.5rem;
  opacity: 0.15;
}

.stat-card span {
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #64748b;
}

.stat-card strong {
  margin-top: 6px;
  font-size: 24px;
  font-weight: 900;
  color: #0f172a;
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif;
}

/* Section Title */
.result-section,
.cumulative-section,
.remarks-section {
  padding: 26px 38px 0;
}

.section-title {
  display: flex;
  align-items: end;
  justify-content: space-between;
  margin-bottom: 14px;
}

.section-title span {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #64748b;
}

.section-title strong {
  font-size: 13px;
  font-weight: 900;
  text-transform: uppercase;
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif;
  background: linear-gradient(135deg, #a855f7, #3b82f6);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

/* Table */
.table-frame {
  overflow: hidden;
  border: 2px solid #e2e8f0;
  border-radius: 16px;
}

table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
}

th {
  padding: 14px 10px;
  background: linear-gradient(135deg, #0a0e27, #111638);
  color: white;
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.08em;
  text-align: center;
  text-transform: uppercase;
}

.table-frame th {
  background: #fff;
  color: #111;
}

th:first-child,
td:first-child {
  width: 26%;
  text-align: left;
  white-space: normal;
}

td {
  padding: 12px 10px;
  border-top: 1px solid #e2e8f0;
  color: #334155;
  font-size: 12px;
  font-weight: 700;
  text-align: center;
  word-break: break-word;
}

.subject-name {
  font-weight: 800;
  color: #0f172a;
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif;
}

.table-frame tbody tr {
  transition: background 0.2s ease;
}

.table-frame tbody tr:hover {
  background: rgba(168, 85, 247, 0.05);
}

.table-frame tbody tr:nth-child(even) {
  background: #f8fafc;
}

.total-cell {
  color: #0f172a;
  font-weight: 900;
  font-size: 13px;
}

.grade-badge {
  display: inline-flex;
  min-width: 36px;
  justify-content: center;
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 11px;
  font-weight: 900;
}

.grade-excellent {
  color: #581c87;
  background: linear-gradient(135deg, #f3e8ff, #e9d5ff);
  border: 2px solid #d8b4fe;
}

.grade-strong {
  color: #854d0e;
  background: linear-gradient(135deg, #fef3c7, #fde68a);
  border: 2px solid #fcd34d;
}

.grade-fair {
  color: #b45309;
  background: linear-gradient(135deg, #fef3c7, #fde68a);
  border: 2px solid #fcd34d;
}

.grade-danger {
  color: #b91c1c;
  background: linear-gradient(135deg, #fee2e2, #fecaca);
  border: 2px solid #fca5a5;
}

.grade-neutral {
  color: #475569;
  background: #f1f5f9;
  border: 2px solid #e2e8f0;
}

/* Cumulative Section */
.cumulative-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
}

.cumulative-card {
  border: 2px solid #e2e8f0;
  border-radius: 16px;
  padding: 14px 16px;
  background: linear-gradient(135deg, #ffffff, #f8fafc);
}

.cumulative-highlight {
  border-color: #a855f7;
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.05), rgba(59, 130, 246, 0.05));
}

.cumulative-card span,
.cumulative-card small {
  display: block;
  color: #64748b;
  font-size: 9px;
  font-weight: 900;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.cumulative-card strong {
  display: block;
  margin: 6px 0;
  font-size: 22px;
  font-weight: 900;
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif;
  background: linear-gradient(135deg, #a855f7, #3b82f6);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

/* Remarks Section */
.remarks-section {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 22px;
  padding-bottom: 28px;
}

.remark-box {
  display: flex;
  min-height: 220px;
  flex-direction: column;
  border: 2px solid #e2e8f0;
  border-radius: 16px;
  padding: 18px;
  position: relative;
  overflow: hidden;
}

.remark-box::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 5px;
}

.teacher-box::before {
  background: linear-gradient(90deg, #a855f7, #ec4899);
}

.principal-box::before {
  background: linear-gradient(90deg, #3b82f6, #06b6d4);
}

.teacher-box {
  background: linear-gradient(135deg, rgba(168, 85, 247, 0.03), #ffffff);
}

.principal-box {
  background: linear-gradient(135deg, rgba(59, 130, 246, 0.03), #ffffff);
}

.remark-box span {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #64748b;
}

.remark-box p {
  min-height: 50px;
  margin: 10px 0 14px;
  color: #334155;
  font-size: 13px;
  font-weight: 600;
  font-style: italic;
  line-height: 1.5;
}

.signature-area {
  margin-top: auto;
}

.signature-line,
.signature-image {
  height: 80px;
  margin-top: auto;
  border-bottom: 2px solid #cbd5e1;
}

.signature-image {
  display: flex;
  align-items: center;
  justify-content: center;
}

.signature-image img {
  max-width: 260px;
  max-height: 76px;
  object-fit: contain;
}

.teacher-name {
  font-family: 'Brush Script MT', 'Segoe Script', cursive;
  font-size: 22px;
  color: #0a0e27;
  text-align: center;
  line-height: 1.1;
  margin-top: 6px;
}

.remark-box strong {
  display: block;
  margin-top: 8px;
  color: #0f172a;
  font-size: 12px;
  font-weight: 900;
  text-align: center;
  text-transform: uppercase;
}

.remark-box small {
  display: block;
  margin-top: 4px;
  color: #64748b;
  font-size: 9px;
  font-weight: 900;
  letter-spacing: 0.08em;
  text-align: center;
  text-transform: uppercase;
}

/* Footer */
.report-footer {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 22px;
  align-items: center;
  padding: 20px 38px;
  background: linear-gradient(135deg, #0a0e27, #111638);
  color: white;
}

.footer-brand strong {
  display: block;
  font-size: 14px;
  font-weight: 900;
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif;
  background: linear-gradient(135deg, #ffffff, #a855f7);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}

.footer-brand span {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.7);
}

.footer-copy p {
  margin: 0;
  color: rgba(255, 255, 255, 0.7);
  font-size: 11px;
  font-weight: 600;
  text-align: right;
}

/* Responsive */
@media (max-width: 860px) {
  .report-header,
  .remarks-section,
  .report-footer {
    grid-template-columns: 1fr;
  }

  .school-contact,
  .student-band,
  .performance-summary,
  .cumulative-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .footer-copy p {
    text-align: left;
  }
}

/* =============================================
   MOBILE RESPONSIVE STYLES (≤ 640px)
   ============================================= */
@media (max-width: 640px) {
  /* Comic Sans for better mobile readability */
  .report-card,
  .report-card *:not(svg):not(path) {
    font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', cursive !important;
  }

  .report-card {
    border-radius: 0 !important;
    margin: 0 !important;
    width: 100% !important;
  }

  .report-header {
    grid-template-columns: 1fr !important;
    gap: 16px !important;
    padding: 20px 16px !important;
  }

  .term-panel {
    flex-direction: row !important;
    justify-content: space-between !important;
    padding: 14px 16px !important;
    align-items: center !important;
  }

  .brand-copy h1 {
    font-size: 22px !important;
  }

  .logo-mark {
    width: 70px !important;
    height: 70px !important;
  }

  .school-contact {
    grid-template-columns: repeat(2, 1fr) !important;
  }

  .student-band {
    grid-template-columns: repeat(2, 1fr) !important;
    padding: 16px !important;
    gap: 10px !important;
  }

  .performance-summary {
    grid-template-columns: repeat(2, 1fr) !important;
    padding: 16px !important;
    gap: 10px !important;
  }

  .result-section {
    padding: 16px !important;
  }

  .table-frame {
    overflow-x: auto !important;
    -webkit-overflow-scrolling: touch !important;
  }

  .table-frame table {
    min-width: 500px !important;
  }

  .remarks-section {
    flex-direction: column !important;
    padding: 16px !important;
    gap: 12px !important;
  }

  .remark-box {
    min-width: 0 !important;
    width: 100% !important;
  }
}

/* Psychomotor Domain */
.psychomotor-section {
  padding: 26px 38px 0;
}

.psychomotor-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.psychomotor-item {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 2px solid #e2e8f0;
  border-radius: 12px;
  padding: 8px 12px;
  background: #f8fafc;
}

.psychomotor-label {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 11px;
  font-weight: 800;
  color: #334155;
  font-family: 'Comic Sans MS', 'Chalkboard SE', 'Comic Neue', sans-serif;
}

.psychomotor-value {
  flex: 0 0 auto;
  display: inline-flex;
  min-width: 28px;
  justify-content: center;
  border-radius: 8px;
  padding: 4px 8px;
  font-size: 12px;
  font-weight: 900;
  color: #581c87;
  background: linear-gradient(135deg, #f3e8ff, #e9d5ff);
  border: 2px solid #d8b4fe;
}

.psychomotor-scale {
  flex: 0 0 auto;
  font-size: 9px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #64748b;
}

/* Print Styles */
@page {
  size: A4;
  margin: 10mm;
}

@media print {
  :global(html),
  :global(body) {
    margin: 0 !important;
    padding: 0 !important;
    min-height: 0 !important;
    height: auto !important;
    background: white !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  /* Neutralize the app's full-viewport (100vh) wrappers. When printing the
     live page these would otherwise stretch to a full A4 page height and push
     a single student's report onto a second page. */
  :global(#app),
  :global(.app-shell),
  :global(.min-h-screen) {
    min-height: 0 !important;
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }

  .no-print {
    display: none !important;
  }

  .report-screen {
    max-width: none !important;
    width: 100% !important;
    padding: 0 !important;
    margin: 0 !important;
    min-height: 0 !important;
  }

  /* Remove any sibling spacing (e.g. space-y-6) so the card starts at the top */
  .report-screen > * {
    margin-top: 0 !important;
    margin-bottom: 0 !important;
  }

  /* Compact page layout: maximize usable space while remaining printable */
  .report-card {
    /* Expand to use the full printable width and increase type for readability */
    width: calc(210mm - 8mm) !important;
    max-width: calc(210mm - 8mm) !important;
    /* Do NOT force a minimum height: a single report must fit on exactly one
       page, so the card is only as tall as its content. */
    min-height: 0 !important;
    height: auto !important;
    margin: 0 auto !important;
    border: 0 !important;
    border-radius: 0 !important;
    box-shadow: none !important;
    overflow: visible !important;
    page-break-inside: avoid !important;
    break-inside: avoid !important;
    transform: none !important;
    transform-origin: top center !important;
    font-size: 14px !important;
    line-height: 1.06 !important;
    padding: 4px 6px !important;
  }

  .watermark-logo {
    opacity: 0.03 !important;
  }

  .report-header {
    grid-template-columns: 1fr 160px !important;
    padding: 8px 8px !important;
    gap: 12px !important;
  }

  .brand-copy h1 {
    font-size: 22px !important;
  }

  .logo-mark {
    width: 80px !important;
    height: 80px !important;
  }

  .term-panel {
    padding: 6px 8px !important;
  }

  .term-panel strong {
    font-size: 20px !important;
  }

  /* 1) Increase Table Font Size + expand vertical padding to fill page */
  .table-frame table th,
  .table-frame table td {
    font-size: 13px !important;
    padding: 10px 8px !important;
    line-height: 1.2 !important;
    vertical-align: middle !important;
  }

  /* Force expanded row height where possible */
  .table-frame table tbody tr {
    height: auto !important;
    min-height: 40px !important;
  }

  /* Ensure first column remains left-aligned but keeps padding */
  .table-frame table th:first-child,
  .table-frame table td:first-child {
    text-align: left !important;
    width: 26% !important;
    padding-left: 10px !important;
  }

  /* 2) Remarks font size and padding */
  .remarks-section { gap: 14px !important; margin-top: 16px !important; }
  .remark-box { padding: 12px !important; min-height: 75px !important; }
  .remark-box p {
    font-size: 13px !important;
    margin: 4px 0 !important;
    line-height: 1.4 !important;
  }

  /* 3) Enlarge signature areas slightly */
  .signature-area {
    margin-top: 15px !important;
  }

  .signature-line,
  .signature-image {
    height: 45px !important;
    margin-top: 4px !important;
    border-bottom: 2px solid #cbd5e1 !important;
  }

  .signature-image img {
    max-width: 180px !important;
    max-height: 40px !important;
    object-fit: contain !important;
  }

  .teacher-name {
    font-size: 12px !important;
    margin-top: 4px !important;
  }

  /* Tighten spacing in footer */
  .report-footer {
    padding: 8px 12px !important;
    gap: 8px !important;
  }

  /* Ensure table header height is reasonable */
  .table-frame thead th {
    padding-top: 14px !important;
    padding-bottom: 14px !important;
  }

  /* Avoid page breaks inside critical sections */
  .report-header,
  .table-frame,
  .psychomotor-section,
  .remarks-section,
  .report-footer {
    page-break-inside: avoid !important;
    break-inside: avoid !important;
  }

  /* Psychomotor domain: keep visually compact so the report stays on one page */
  .psychomotor-section {
    padding: 10px 8px 0 !important;
  }
  .psychomotor-section .section-title {
    margin-bottom: 6px !important;
  }
  .psychomotor-grid {
    grid-template-columns: repeat(3, 1fr) !important;
    gap: 6px !important;
  }
  .psychomotor-item {
    padding: 4px 8px !important;
    border-radius: 8px !important;
    gap: 6px !important;
  }
  .psychomotor-label {
    font-size: 11px !important;
  }
  .psychomotor-value {
    min-width: 22px !important;
    padding: 2px 6px !important;
    font-size: 12px !important;
  }
  .psychomotor-scale {
    font-size: 9px !important;
  }

  /* Hide less-critical sections to force single-page output */
  .preview-banner,
  .cumulative-section,
  .performance-summary,
  .watermark-logo,
  .school-contact,
  .report-footer {
    display: none !important;
  }

  /* Tighten header and brand spacing */
  .report-header {
    padding: 6px 8px !important;
    gap: 8px !important;
    grid-template-columns: 1fr 120px !important;
  }

  .brand-copy h1 { 
    font-size: 18px !important;
    background: none !important;
    -webkit-text-fill-color: #000 !important;
    color: #000 !important; 
  }
  .logo-mark { 
    width: 60px !important; 
    height: 60px !important;
    background: transparent !important;
    backdrop-filter: none !important;
    box-shadow: none !important;
    border: 2px solid #ccc !important;
    display: block !important;
  }
  .logo-mark img {
    display: block !important;
    width: 100% !important;
    height: 100% !important;
    max-width: none !important;
    object-fit: contain !important;
    padding: 2px !important; 
    opacity: 1 !important;
    visibility: visible !important;
    print-color-adjust: economy !important;
    -webkit-print-color-adjust: economy !important;
  }
  .student-band { gap: 8px !important; padding: 8px 12px 0 !important; }

  .table-frame thead th {
    padding-top: 12px !important;
    padding-bottom: 12px !important;
    font-size: 12px !important;
    font-weight: 800 !important;
    color: #000 !important;
    background: #fff !important;
    border-bottom: 1px solid #64748b !important;
  }

  .table-frame td {
    padding: 10px 8px !important;
    font-size: 14px !important;
    font-weight: 900 !important;
    color: #000 !important;
    line-height: 1.3 !important;
  }

  /* Final fallback: reduce page margin if still overflowing */
  @page { size: A4; margin: 4mm !important; }
  .print-card { zoom: 1.0 !important; }
}
</style>
