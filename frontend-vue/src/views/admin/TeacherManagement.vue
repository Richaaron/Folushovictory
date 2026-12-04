<script setup lang="ts">
import { ref, onMounted, computed, watch, nextTick } from 'vue'
import { 
  Search, 
  Trash2, 
  Edit2, 
  UserPlus,
  Loader2,
  X,
  Mail,
  Lock,
  Copy,
  Check
} from 'lucide-vue-next'
import api from '../../services/api'

const teachers = ref<any[]>([])
const classes = ref<any[]>([])
const subjects = ref<any[]>([])
const loading = ref(true)
const creating = ref(false)
const searchQuery = ref('')
const showAddModal = ref(false)
const showEditModal = ref(false)
const editingTeacher = ref<any>(null)
// Guards the edit-modal watchers so simply opening the modal (null -> teacher)
// does NOT wipe the teacher's existing classes/subjects.
const suppressEditWatchers = ref(false)
const credentialNotice = ref<{
  displayName: string
  email: string
  username: string
  temporaryPassword: string
  emailError: string
} | null>(null)
const copiedCredential = ref('')
const credentialCopyError = ref('')
const newTeacher = ref({ 
  displayName: '', 
  email: '',
  department: 'Primary/Nursery', // 'Primary/Nursery' or 'Secondary'
  roleType: 'Subject Teacher', // 'Form Teacher', 'Subject Teacher', or 'Dual Role'
  secondaryLevel: 'Both', // 'JSS', 'SSS', or 'Both'
  formClassIds: [] as string[], // For Form/Dual roles (a teacher may oversee several classes)
  selectedClassIds: [] as string[], // For Subject/Dual roles
  assignedSubjectIds: [] as string[]
})

const getFormClassIds = (teacher: any): string[] => {
  if (Array.isArray(teacher?.formClassIds) && teacher.formClassIds.length) return teacher.formClassIds
  return teacher?.formClassId ? [teacher.formClassId] : []
}

const getTeacherFormClassNames = (teacher: any) => {
  return getFormClassIds(teacher)
    .map((id: string) => classes.value.find((c: any) => c.id === id)?.name)
    .filter(Boolean) as string[]
}

const isPrimaryClass = (classId: string) => {
  const cls = classes.value.find((c: any) => c.id === classId)
  if (!cls) return false
  return normalizeLevel(cls.level) === 'Primary'
}

const normalizeLevel = (value: string) => {
  const normalized = String(value || '').trim().toUpperCase()
  if (['PRY', 'NUR', 'PRIMARY'].includes(normalized) || normalized.startsWith('PRE')) return 'Primary'
  if (normalized.startsWith('JSS') || normalized.includes('JUNIOR SECONDARY') || normalized.startsWith('JR')) return 'JSS'
  if (normalized.startsWith('SSS') || normalized.includes('SENIOR SECONDARY') || normalized.startsWith('SR')) return 'SSS'
  return normalized
}

const isSecondaryClass = (classItem: any) => {
  const level = normalizeLevel(classItem.level || classItem.name)
  return level === 'JSS' || level === 'SSS'
}

const subjectMatchesId = (subject: any, subjectId: string) => {
  return subject?.id === subjectId || (subject?.aliasIds || []).includes(subjectId)
}

const canonicalSubjectIdFor = (subjectId: string) => {
  const subject = subjects.value.find((s: any) => subjectMatchesId(s, subjectId))
  return subject?.id || subjectId
}

const normalizeAssignedSubjectIds = (subjectIds: string[] = []) => {
  return [...new Set(subjectIds.map(canonicalSubjectIdFor))]
}

const getTeacherDepartment = (teacher: any) => {
  const primarySubjects = subjects.value.filter((s: any) => normalizeLevel(s.level) === 'Primary')
  const hasPrimarySubject = teacher.assignedSubjectIds?.some((id: string) => primarySubjects.some((subject: any) => subjectMatchesId(subject, id)))
  const hasPrimaryFormClass = getFormClassIds(teacher).some((id: string) => isPrimaryClass(id))
  const hasPrimarySelectedClass = teacher.selectedClassIds?.some((id: string) => isPrimaryClass(id))
  return (hasPrimarySubject || hasPrimaryFormClass || hasPrimarySelectedClass) ? 'Primary/Nursery' : 'Secondary'
}

const getTeacherSecondaryLevel = (teacher: any) => {
  if (!teacher.assignedSubjectIds?.length) return 'Both'
  const hasJss = subjects.value.some((s: any) => teacher.assignedSubjectIds.some((id: string) => subjectMatchesId(s, id)) && normalizeLevel(s.level) === 'JSS')
  const hasSss = subjects.value.some((s: any) => teacher.assignedSubjectIds.some((id: string) => subjectMatchesId(s, id)) && normalizeLevel(s.level) === 'SSS')
  if (hasJss && !hasSss) return 'JSS'
  if (!hasJss && hasSss) return 'SSS'
  return 'Both'
}

const getTeacherRoleType = (teacher: any) => {
  const hasFormClasses = getFormClassIds(teacher).length > 0
  if (hasFormClasses && teacher.selectedClassIds?.length > 0) return 'Dual Role'
  if (hasFormClasses) return 'Form Teacher'
  return 'Subject Teacher'
}

const enrichTeacher = (teacher: any) => ({
  ...teacher,
  assignedSubjectIds: normalizeAssignedSubjectIds(teacher.assignedSubjectIds || []),
  department: getTeacherDepartment(teacher),
  secondaryLevel: getTeacherSecondaryLevel(teacher),
  roleType: getTeacherRoleType(teacher)
})

const fetchTeachers = async () => {
  loading.value = true
  try {
    const [tResp, cResp, sResp] = await Promise.all([
      api.get('/api/admin/teachers'),
      api.get('/api/admin/classes'),
      api.get('/api/admin/subjects')
    ])
    classes.value = cResp.data.classes || []
    subjects.value = sResp.data.subjects || []
    teachers.value = (tResp.data.teachers || []).map(enrichTeacher)
  } catch (err) {
    console.error('Error fetching teachers data:', err)
  } finally {
    loading.value = false
  }
}

// Auto-assign subjects for Primary/Nursery classes
watch(() => [...newTeacher.value.formClassIds], (newIds) => {
  if (!newIds.length || newTeacher.value.department !== 'Primary/Nursery') return
  
  // ONLY assign Primary subjects to Primary teachers
  newTeacher.value.assignedSubjectIds = subjects.value
    .filter(s => normalizeLevel(s.level) === 'Primary')
    .map(s => s.id)
})

// Reset fields on department change
watch(() => newTeacher.value.department, (newDept) => {
  newTeacher.value.formClassIds = []
  newTeacher.value.selectedClassIds = []
  newTeacher.value.assignedSubjectIds = []
  if (newDept === 'Primary/Nursery') {
    newTeacher.value.roleType = 'Dual Role'
  } else {
    newTeacher.value.roleType = 'Subject Teacher'
    newTeacher.value.secondaryLevel = 'Both'
  }
})

// Edit Modal Watchers
// These only react to changes the admin makes INSIDE the modal. When the modal
// is opened we suppress them so the teacher's saved selections are preserved.
watch(() => editingTeacher.value?.department, (newDept) => {
  if (suppressEditWatchers.value) return
  if (!editingTeacher.value || !newDept) return
  editingTeacher.value.formClassIds = []
  editingTeacher.value.selectedClassIds = []
  editingTeacher.value.assignedSubjectIds = []
  if (newDept === 'Primary/Nursery') {
    editingTeacher.value.roleType = 'Dual Role'
  } else {
    editingTeacher.value.roleType = 'Subject Teacher'
    editingTeacher.value.secondaryLevel = 'Both'
  }
})

watch(() => editingTeacher.value?.secondaryLevel, () => {
  if (suppressEditWatchers.value) return
  if (!editingTeacher.value) return
  editingTeacher.value.assignedSubjectIds = []
})

watch(() => [...(editingTeacher.value?.formClassIds || [])], (newIds) => {
  if (suppressEditWatchers.value) return
  if (!editingTeacher.value || !newIds.length || editingTeacher.value.department !== 'Primary/Nursery') return
  // ONLY assign Primary subjects to Primary teachers
  editingTeacher.value.assignedSubjectIds = subjects.value
    .filter(s => normalizeLevel(s.level) === 'Primary')
    .map(s => s.id)
})

const isValidEmailAddress = (value: string) => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

const copyCredential = async (value: string, field: string) => {
  credentialCopyError.value = ''
  try {
    await navigator.clipboard.writeText(value)
    copiedCredential.value = field
    window.setTimeout(() => {
      if (copiedCredential.value === field) copiedCredential.value = ''
    }, 2000)
  } catch (err) {
    console.error('Unable to copy teacher credentials:', err)
    credentialCopyError.value = 'Copy is unavailable in this browser. Select the text above and copy it manually.'
  }
}

const handleAddTeacher = async () => {
  if (!newTeacher.value.displayName) return
  const trimmedEmail = newTeacher.value.email ? newTeacher.value.email.trim() : ''
  if (!trimmedEmail) {
    alert("Enter the teacher's email address so the login details can be sent.")
    return
  }
  if (trimmedEmail && !isValidEmailAddress(trimmedEmail)) {
    alert('Please enter a valid email address before enrolling a teacher.')
    return
  }

  creating.value = true
  try {
    const { data } = await api.post('/api/admin/teachers', {
      displayName: newTeacher.value.displayName,
      email: trimmedEmail,
      formClassIds: newTeacher.value.formClassIds,
      subjectIds: newTeacher.value.assignedSubjectIds
    })
    const teacher = data.teacher
    if (!teacher?.username) {
      throw new Error('The server did not return the teacher login details.')
    }
    const emailSent = teacher.emailSent
    const adminEmailSent = teacher.adminEmailSent

    showAddModal.value = false
    newTeacher.value = { 
      displayName: '', 
      email: '', 
      department: 'Primary/Nursery',
      roleType: 'Subject Teacher',
      secondaryLevel: 'Both',
      formClassIds: [], 
      selectedClassIds: [],
      assignedSubjectIds: [] 
    }
    if (!emailSent || !adminEmailSent) {
      if (teacher.temporaryPassword) {
        credentialNotice.value = {
          displayName: teacher.displayName,
          email: teacher.email,
          username: teacher.username,
          temporaryPassword: teacher.temporaryPassword,
          emailError: teacher.emailError || 'The login email could not be delivered.'
        }
        copiedCredential.value = ''
        credentialCopyError.value = ''
      } else {
        alert(`Teacher account created, but one or more credential emails could not be sent. Use Resend Credentials to generate and deliver a new password.`)
      }
    } else {
      alert(`Teacher account created.\n\nTeacher code: ${teacher.username}\nLogin details were emailed to ${trimmedEmail} and an admin copy was sent to ${teacher.adminEmail || 'the configured admin email'}.`)
    }
    await fetchTeachers()
  } catch (err: any) {
    console.error('Error adding teacher:', err)
    const errorMsg = err.response?.data?.error || err.message || 'Unable to create faculty profile right now. Please try again.'
    alert(`❌ Enrollment Failed: ${errorMsg}`)
  } finally {
    creating.value = false
  }
}

const handleResendCredentials = async (teacher: any) => {
  if (!confirm(`Are you sure you want to reset and resend credentials for ${teacher.displayName}? This will generate a new password.`)) return
  
  creating.value = true // Show loading state
  try {
    const { data } = await api.post(`/api/admin/teachers/${teacher.username}/resend-credentials`)
    alert(`✅ ${data.message}`)
  } catch (err: any) {
    console.error('Error resending credentials:', err)
    const errorMsg = err.response?.data?.error || 'Failed to resend credentials.'
    const password = err.response?.data?.password
    if (password) {
      credentialNotice.value = {
        displayName: teacher.displayName,
        email: teacher.email,
        username: teacher.username,
        temporaryPassword: password,
        emailError: errorMsg
      }
      copiedCredential.value = ''
      credentialCopyError.value = ''
    } else {
      alert(`❌ ${errorMsg}`)
    }
  } finally {
    creating.value = false
  }
}

const handleDelete = async (username: string) => {
  if (!confirm(`Are you sure you want to delete staff account: ${username}? This action cannot be undone.`)) return
  
  loading.value = true
  try {
    const { data } = await api.delete(`/api/admin/teachers/${username}`)
    await fetchTeachers()
    alert(data.message || `✅ Staff account ${username} deleted successfully.`)
  } catch (err: any) {
    console.error('Error deleting teacher:', err)
    const errorMsg = err.response?.data?.error || 'Failed to delete teacher account. Please check your connection and try again.'
    alert(`❌ Deletion Failed: ${errorMsg}`)
  } finally {
    loading.value = false
  }
}

const openEditModal = (teacher: any) => {
  // Suppress the destructive watchers while we seed the form so the teacher's
  // existing classes and subjects stay selected.
  suppressEditWatchers.value = true
  editingTeacher.value = { 
    ...teacher, 
    department: getTeacherDepartment(teacher), 
    roleType: getTeacherRoleType(teacher),
    secondaryLevel: getTeacherSecondaryLevel(teacher),
    formClassIds: [...getFormClassIds(teacher)],
    selectedClassIds: [...(teacher.selectedClassIds || [])],
    assignedSubjectIds: normalizeAssignedSubjectIds(teacher.assignedSubjectIds || [])
  }
  showEditModal.value = true
  nextTick(() => {
    suppressEditWatchers.value = false
  })
}

const filteredTeachers = computed(() => {
  if (!searchQuery.value) return teachers.value
  const query = searchQuery.value.toLowerCase()
  return teachers.value.filter(t => 
    t.displayName.toLowerCase().includes(query) || 
    t.username.toLowerCase().includes(query)
  )
})

const filteredClasses = computed(() => {
  if (newTeacher.value.department === 'Primary/Nursery') {
    return classes.value.filter(c => {
      const lvl = String(c.level).toUpperCase()
      return lvl.includes('PRY') || lvl.includes('NUR') || lvl.includes('PRE')
    })
  }
  const level = newTeacher.value.secondaryLevel
  if (level === 'Both') return classes.value.filter(c => {
    const lvl = String(c.level).toUpperCase()
    return lvl.includes('JSS') || lvl.includes('SSS') || lvl.includes('SS')
  })
  return classes.value.filter(c => String(c.level).toUpperCase().includes(level))
})

const filteredSubjects = computed(() => {
  if (newTeacher.value.department === 'Primary/Nursery') {
    return subjects.value.filter(s => normalizeLevel(s.level) === 'Primary')
  }
  
  const level = newTeacher.value.secondaryLevel
  if (level === 'Both') return subjects.value.filter(s => normalizeLevel(s.level) === 'JSS' || normalizeLevel(s.level) === 'SSS')
  return subjects.value.filter(s => normalizeLevel(s.level) === level)
})

const filteredEditClasses = computed(() => {
  if (!editingTeacher.value) return []
  if (editingTeacher.value.department === 'Primary/Nursery') {
    return classes.value.filter(c => {
      const lvl = String(c.level).toUpperCase()
      return lvl.includes('PRY') || lvl.includes('NUR') || lvl.includes('PRE')
    })
  }
  return classes.value.filter(isSecondaryClass)
})

const filteredEditSubjects = computed(() => {
  if (!editingTeacher.value) return []
  const assignedIds = editingTeacher.value.assignedSubjectIds || []
  const isAssigned = (subject: any) => assignedIds.some((id: string) => subjectMatchesId(subject, id))

  let list: any[]
  if (editingTeacher.value.department === 'Primary/Nursery') {
    list = subjects.value.filter(s => normalizeLevel(s.level) === 'Primary')
  } else {
    const level = editingTeacher.value.secondaryLevel
    list = level === 'Both'
      ? subjects.value.filter(s => normalizeLevel(s.level) === 'JSS' || normalizeLevel(s.level) === 'SSS')
      : subjects.value.filter(s => normalizeLevel(s.level) === level)
  }

  // Always keep the teacher's already-assigned subjects in the list so opening
  // the modal never silently drops an existing selection.
  const extra = subjects.value.filter(s => isAssigned(s) && !list.includes(s))
  return [...list, ...extra]
})

const getSecondarySubjectNames = (teacher: any) => {
  if (!teacher?.assignedSubjectIds?.length) return []
  return subjects.value
    .filter(s => teacher.assignedSubjectIds.some((id: string) => subjectMatchesId(s, id)) && (normalizeLevel(s.level) === 'JSS' || normalizeLevel(s.level) === 'SSS'))
    .map(s => s.name)
}

const handleUpdateTeacher = async () => {
  if (!editingTeacher.value?.displayName) return
  const updatedTeacherUsername = editingTeacher.value.username
  creating.value = true // Reuse creating spinner
  try {
    // Atomic Update (Metadata + Form Classes + Assignments)
    // For Primary/Nursery Dual Role, restrict subject classes to the selected form classes
    const formClassIds = editingTeacher.value.formClassIds || []
    const classIds = (editingTeacher.value.department === 'Primary/Nursery' && formClassIds.length)
      ? formClassIds
      : (editingTeacher.value.roleType === 'Form Teacher' ? formClassIds : [])

    await api.put(`/api/admin/teachers/${editingTeacher.value.username}`, {
      displayName: editingTeacher.value.displayName,
      email: editingTeacher.value.email,
      formClassIds,
      classIds,
      subjectIds: editingTeacher.value.assignedSubjectIds || []
    })
    
    showEditModal.value = false
    await fetchTeachers()
    
    // Scroll to the updated teacher card
    await new Promise(resolve => setTimeout(resolve, 100))
    const teacherCard = document.querySelector(`article[data-teacher="${updatedTeacherUsername}"]`)
    if (teacherCard) {
      teacherCard.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    
    alert('✅ Faculty profile updated successfully!')
  } catch (err: any) {
    console.error('Error updating teacher:', err)
    const errorMsg = err.response?.data?.error || 'Failed to update teacher profile. Please try again.'
    alert(`❌ Update Failed: ${errorMsg}`)
  } finally {
    creating.value = false
  }
}

onMounted(fetchTeachers)
</script>

<template>
  <div class="w-full min-w-0 max-w-full space-y-4 overflow-x-clip fade-in relative sm:space-y-8">
    <span class="floating-math" aria-hidden="true">∑</span>
    <!-- Header -->
    <section class="parchment-card min-w-0 p-4 sm:p-6 lg:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6">
      <div>
        <div class="flex items-center gap-3 mb-4">
          <div class="h-1 w-10 bg-[#C9A84C] rounded-full"></div>
          <span class="text-[8px] sm:text-[10px] font-black uppercase tracking-[0.3em] text-[#C9A84C]/60">Personnel Core</span>
        </div>
        <h1 class="academic-heading text-2xl sm:text-3xl text-[#FAFAF7]">Staff Faculty</h1>
        <div class="gold-accent"></div>
        <p class="text-sm text-[#F5F0E8]/50 max-w-2xl">Institutional Onboarding & Resource Allocation</p>
      </div>
      <button 
        @click="showAddModal = true"
        class="chalkboard-btn chalkboard-btn-gold"
      >
        <UserPlus class="w-4 h-4" />
        <span>Enroll New Faculty</span>
      </button>
    </section>

    <!-- Filters & Search -->
    <div class="parchment-card min-w-0 p-3 sm:p-6 flex flex-col gap-4">
      <div class="relative flex-grow">
        <Search class="absolute left-3 sm:left-6 top-1/2 -translate-y-1/2 w-4 sm:w-5 h-4 sm:h-5 text-[#C9A84C]/50 flex-shrink-0" />
        <input 
          v-model="searchQuery"
          type="text" 
          placeholder="Search faculty..."
          class="academic-input pl-10 sm:pl-16"
        />
      </div>
    </div>

    <!-- Teachers Directory -->
    <section class="parchment-card min-w-0 overflow-hidden p-2 sm:p-6">
      <div class="min-w-0 p-2 sm:p-6 border-b border-[#C9A84C]/10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p class="text-[9px] uppercase tracking-[0.3em] text-[#C9A84C]/50 font-bold">Faculty Directory</p>
          <h2 class="academic-heading text-xl text-[#FAFAF7] mt-1">Active teachers overview</h2>
          <p class="mt-2 text-xs text-[#F5F0E8]/50 max-w-2xl">Manage teacher profiles, resend credentials, and keep staffing aligned.</p>
        </div>
        <div class="grid grid-cols-2 gap-2 sm:flex sm:gap-3">
          <div class="rounded-xl bg-[#1B2A4A]/80 border border-[#C9A84C]/15 p-2.5 sm:p-4 text-center min-w-0 sm:min-w-[90px]">
            <p class="text-[8px] uppercase tracking-[0.25em] text-[#C9A84C]/50 font-bold">Total</p>
            <p class="academic-heading text-xl text-[#FAFAF7] mt-1">{{ teachers.length }}</p>
          </div>
          <div class="rounded-xl bg-[#1B2A4A]/80 border border-[#C9A84C]/15 p-2.5 sm:p-4 text-center min-w-0 sm:min-w-[90px]">
            <p class="text-[8px] uppercase tracking-[0.25em] text-[#C9A84C]/50 font-bold">Visible</p>
            <p class="academic-heading text-xl text-[#FAFAF7] mt-1">{{ filteredTeachers.length }}</p>
          </div>
        </div>
      </div>

      <div v-if="loading" class="min-h-[320px] flex items-center justify-center p-12">
        <Loader2 class="w-14 h-14 text-nebula-500 animate-spin" />
      </div>

      <div v-else class="min-w-0 p-2 sm:p-6">
        <div v-if="filteredTeachers.length === 0" class="p-8 sm:p-12 text-center rounded-[2rem] bg-slate-900/70 border border-slate-700/70">
          <div class="mx-auto mb-6 h-16 sm:h-20 w-16 sm:w-20 rounded-3xl border border-slate-700/70 bg-slate-950/80 flex items-center justify-center text-slate-400">
            <Search class="w-6 sm:w-8 h-6 sm:h-8" aria-hidden="true" />
          </div>
          <p class="text-xs font-black uppercase tracking-[0.3em] text-slate-400">No faculty matches found</p>
          <p class="mt-3 text-sm text-slate-500">Adjust your filter or enroll a new staff member to populate the directory.</p>
        </div>

        <div v-else class="grid min-w-0 gap-3">
          <article v-for="teacher in filteredTeachers" :key="teacher.username" :data-teacher="teacher.username" class="min-w-0 max-w-full overflow-hidden rounded-xl border border-[#C9A84C]/12 bg-[#1B2A4A]/40 p-3 sm:p-6 transition-all hover:border-[#C9A84C]/25 hover:bg-[#1B2A4A]/60">
            <div class="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="flex items-center gap-4 min-w-0">
                <div class="h-11 w-11 sm:h-14 sm:w-14 shrink-0 rounded-xl bg-[#1B2A4A]/80 border border-[#C9A84C]/20 flex items-center justify-center text-lg sm:text-xl font-black text-[#C9A84C]">
                  {{ teacher.displayName.charAt(0) }}
                </div>
                <div class="min-w-0 flex-1">
                  <p class="break-words text-sm sm:text-lg font-black text-[#FAFAF7]">{{ teacher.displayName }}</p>
                  <div class="mt-1.5 flex min-w-0 flex-col gap-1 text-[10px] sm:text-[9px] uppercase tracking-normal sm:tracking-[0.18em] text-[#F5F0E8]/40">
                    <span class="min-w-0 break-all">@{{ teacher.username }}</span>
                    <span class="min-w-0 break-all">{{ teacher.email || 'No Email' }}</span>
                  </div>
                </div>
              </div>
              <div class="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
                <button v-if="teacher.email" @click="handleResendCredentials(teacher)" class="p-2.5 rounded-xl bg-[#1B2A4A]/80 border border-[#C9A84C]/12 text-[#F5F0E8]/50 hover:text-[#7A9E7E] hover:border-[#7A9E7E]/30 transition-all min-h-[36px] min-w-[36px] flex items-center justify-center">
                  <Mail class="w-4 h-4" />
                </button>
                <button @click="openEditModal(teacher)" class="p-2.5 rounded-xl bg-[#1B2A4A]/80 border border-[#C9A84C]/12 text-[#F5F0E8]/50 hover:text-[#C9A84C] hover:border-[#C9A84C]/30 transition-all min-h-[36px] min-w-[36px] flex items-center justify-center">
                  <Edit2 class="w-4 h-4" />
                </button>
                <button @click="handleDelete(teacher.username)" class="p-2.5 rounded-xl bg-[#1B2A4A]/80 border border-[#C9A84C]/12 text-[#F5F0E8]/50 hover:text-[#B45A74] hover:border-[#B45A74]/30 transition-all min-h-[36px] min-w-[36px] flex items-center justify-center">
                  <Trash2 class="w-4 h-4" />
                </button>
              </div>
            </div>
            <div class="mt-3 grid min-w-0 gap-2 sm:mt-5 sm:gap-3 sm:grid-cols-3">
              <div class="min-w-0 rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-3 sm:p-4">
                <p class="text-[8px] uppercase tracking-[0.25em] text-[#C9A84C]/50 font-bold">Department</p>
                <p class="mt-1 text-sm font-black text-[#FAFAF7]">{{ teacher.department || 'Secondary' }}</p>
              </div>
              <div class="min-w-0 rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-3 sm:p-4">
                <p class="text-[8px] uppercase tracking-[0.25em] text-[#C9A84C]/50 font-bold">Role</p>
                <p class="mt-1 text-sm font-black text-[#FAFAF7]">{{ getFormClassIds(teacher).length ? 'Form Teacher' : 'Subject Teacher' }}</p>
              </div>
              <div class="min-w-0 rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-3 sm:p-4">
                <p class="text-[8px] uppercase tracking-[0.25em] text-[#C9A84C]/50 font-bold">Form Classes</p>
                <p class="mt-1 text-sm font-black text-[#FAFAF7]">{{ getTeacherFormClassNames(teacher).join(', ') || 'Not Assigned' }}</p>
              </div>
              <div v-if="teacher.department !== 'Primary/Nursery'" class="min-w-0 overflow-hidden rounded-xl border border-[#C9A84C]/10 bg-[#1B2A4A]/60 p-3 sm:p-4 col-span-full">
                <p class="text-[8px] uppercase tracking-[0.25em] text-[#C9A84C]/50 font-bold">Secondary Subjects</p>
                <div class="mt-3 flex flex-wrap gap-2">
                  <span v-for="subject in getSecondarySubjectNames(teacher)" :key="subject" class="rounded-full bg-[#C9A84C]/10 border border-[#C9A84C]/20 px-3 py-1 text-xs font-bold text-[#C9A84C]/80">
                    {{ subject }}
                  </span>
                  <span v-if="getSecondarySubjectNames(teacher).length === 0" class="text-sm font-black text-slate-400">No secondary subjects assigned</span>
                </div>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>

    <!-- Add Teacher Modal -->
    <transition 
      enter-active-class="transition duration-500 ease-out"
      enter-from-class="opacity-0 scale-95"
      enter-to-class="opacity-100 scale-100"
      leave-active-class="transition duration-300 ease-in"
      leave-from-class="opacity-100 scale-100"
      leave-to-class="opacity-0 scale-95"
    >
      <div v-if="showAddModal" class="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="add-teacher-title">
        <div class="absolute inset-0 bg-[#1B2A4A]/80 backdrop-blur-xl transition-opacity" @click="showAddModal = false"></div>
        <div class="parchment-card p-6 md:p-10 w-full max-w-2xl shadow-2xl relative z-10 max-h-[95vh] overflow-y-auto">
          <div class="flex items-center justify-between mb-8 md:mb-10">
            <div class="flex items-center gap-5">
              <div class="h-12 w-12 md:h-14 md:w-14 rounded-2xl nebula-gradient flex items-center justify-center text-white shadow-2xl shadow-nebula-500/30">
                <UserPlus class="w-6 h-6 md:w-7 md:h-7" aria-hidden="true" />
              </div>
              <div>
                <h2 id="add-teacher-title" class="text-2xl md:text-3xl font-black text-slate-900 dark:text-white tracking-tighter leading-none">Enroll Faculty</h2>
                <p class="text-[10px] font-black text-nebula-500 uppercase tracking-[0.2em] mt-2">Staff Access Generation</p>
              </div>
            </div>
            <button @click="showAddModal = false" class="h-10 w-10 md:h-12 md:w-12 rounded-xl bg-slate-900/60 border border-slate-700/60 text-slate-200 flex items-center justify-center hover:bg-rose-500 hover:text-white transition-all" aria-label="Close Modal">
              <X class="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          
          <div class="space-y-6 md:space-y-8">
            <div v-if="creating" class="rounded-[1.5rem] bg-slate-900/60 border border-slate-700/60 p-4 text-slate-200 text-sm font-bold tracking-tight">
              <div class="flex items-center gap-3">
                <Loader2 class="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Creating the teacher account and emailing login details. This may take a few seconds.</span>
              </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8">
              <div class="space-y-2">
                <label for="new-display-name" class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Legal Full Name</label>
                <input id="new-display-name" v-model="newTeacher.displayName" type="text" class="w-full px-8 py-4 md:py-5 bg-slate-900/60 border border-slate-700/70 rounded-[1.5rem] text-sm font-bold text-white focus:bg-slate-950 focus:border-nebula-500/30 outline-none transition-all" placeholder="e.g. Samuel Okafor" />
              </div>
              
              <div class="space-y-2">
                <label for="new-email" class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Official Email</label>
                <input id="new-email" v-model="newTeacher.email" type="email" required class="w-full px-8 py-4 md:py-5 bg-slate-900/60 border border-slate-700/70 rounded-[1.5rem] text-sm font-bold text-white focus:bg-slate-950 focus:border-nebula-500/30 outline-none transition-all" placeholder="s.okafor@fvs.edu" />
              </div>
            </div>

            <!-- Department Selection -->
            <div class="space-y-3">
              <label class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Operational Department</label>
              <div class="grid grid-cols-2 gap-4 p-2 bg-slate-900/50 rounded-[2rem] border border-slate-700/80">
                <button 
                  @click="newTeacher.department = 'Primary/Nursery'"
                  :class="newTeacher.department === 'Primary/Nursery' ? 'nebula-gradient text-white shadow-xl shadow-nebula-500/20' : 'text-slate-300 hover:bg-slate-800/70'"
                  class="py-4 rounded-[1.5rem] text-[10px] font-black uppercase tracking-[0.2em] transition-all"
                >Primary/Nursery</button>
                <button 
                  @click="newTeacher.department = 'Secondary'"
                  :class="newTeacher.department === 'Secondary' ? 'nebula-gradient text-white shadow-xl shadow-nebula-500/20' : 'text-slate-300 hover:bg-slate-800/70'"
                  class="py-4 rounded-[1.5rem] text-[10px] font-black uppercase tracking-[0.2em] transition-all"
                >Secondary</button>
              </div>
            </div>

            <!-- Class Assignment - Always shown for Primary/Nursery, conditional for Secondary -->
            <div v-if="newTeacher.department === 'Primary/Nursery' || (newTeacher.department === 'Secondary' && (newTeacher.roleType === 'Form Teacher' || newTeacher.roleType === 'Dual Role'))" class="space-y-3 animate-slide-up">
              <label class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Form Class Governance</label>
              <p class="text-[10px] text-slate-500 ml-4">Select one or more classes this teacher will oversee as form teacher.</p>
              <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-64 overflow-y-auto p-6 bg-slate-900/30 rounded-[2.5rem] border border-slate-700/70 scrollbar-premium">
                <label v-for="cls in filteredClasses" :key="cls.id" class="relative flex items-center gap-3 p-4 rounded-2xl cursor-pointer transition-all" :class="[newTeacher.formClassIds.includes(cls.id) ? 'bg-nebula-500 text-white shadow-xl shadow-nebula-500/20' : 'bg-slate-900/60 text-slate-200 hover:bg-slate-800/80 border border-slate-700/60']">
                  <input type="checkbox" :value="cls.id" v-model="newTeacher.formClassIds" class="hidden" />
                  <span class="text-[10px] font-black uppercase tracking-widest leading-tight">{{ cls.name }}</span>
                  <div v-if="newTeacher.formClassIds.includes(cls.id)" class="absolute top-2 right-2 h-2 w-2 bg-white rounded-full"></div>
                </label>
                <p v-if="filteredClasses.length === 0" class="col-span-full text-xs text-slate-400">No classes available for this department.</p>
              </div>
            </div>

            <!-- Role Selection (for Secondary) -->
            <div v-if="newTeacher.department === 'Secondary'" class="space-y-3 animate-slide-up">
              <label class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Academic Specialization</label>
              <div class="grid grid-cols-3 gap-3">
                <button 
                  v-for="role in ['Form Teacher', 'Subject Teacher', 'Dual Role']" 
                  :key="role"
                  @click="newTeacher.roleType = role"
                  :class="newTeacher.roleType === role ? 'bg-nebula-500 text-white shadow-lg' : 'bg-slate-900/60 text-slate-200 border border-slate-700/60 hover:bg-slate-800/80'"
                  class="py-4 rounded-2xl text-[9px] font-black uppercase tracking-[0.1em] transition-all"
                >{{ role }}</button>
              </div>
            </div>

            <!-- Multi-Class Selection removed - teachers automatically assigned to all classes at subject level -->

            <!-- Automated Subject Assignment -->
            <div v-if="newTeacher.roleType === 'Subject Teacher' || newTeacher.roleType === 'Dual Role'" class="space-y-4 animate-slide-up">
              <label class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Curriculum Specializations</label>
              <div v-if="newTeacher.department === 'Primary/Nursery'" class="p-8 bg-nebula-500/[0.03] rounded-[2.5rem] border border-nebula-500/20 relative overflow-hidden">
                <div class="absolute -right-10 -bottom-10 h-32 w-32 bg-nebula-500 blur-[60px] opacity-10"></div>
                <p class="text-[11px] font-black text-nebula-500 uppercase tracking-[0.3em] flex items-center gap-3 mb-4">
                  <div class="h-1.5 w-1.5 rounded-full bg-nebula-500 animate-pulse"></div>
                  Master Instructor Curriculum
                </p>
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                   <div v-for="sub in filteredSubjects" :key="sub.id" class="flex items-center gap-3 p-3 bg-slate-900/60 rounded-xl border border-slate-700/60">
                     <div class="w-1.5 h-1.5 rounded-full bg-emerald-500"></div>
                     <span class="text-[10px] font-extrabold text-slate-200 uppercase tracking-tight">{{ sub.name }}</span>
                   </div>
                </div>
              </div>
              <div v-else class="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-64 overflow-y-auto p-6 bg-slate-900/30 rounded-[2.5rem] border border-slate-700/60 scrollbar-premium">
                <label v-for="sub in filteredSubjects" :key="sub.id" class="relative flex flex-col p-4 rounded-2xl cursor-pointer group transition-all" :class="[newTeacher.assignedSubjectIds.includes(sub.id) ? 'bg-emerald-500 text-white shadow-xl shadow-emerald-500/20' : 'bg-slate-900/60 text-slate-200 hover:bg-emerald-900/20 border border-slate-700/60']">
                  <input type="checkbox" :value="sub.id" v-model="newTeacher.assignedSubjectIds" class="hidden" />
                  <span class="text-[10px] font-black uppercase tracking-widest leading-tight">{{ sub.name }}</span>
                  <span class="text-[8px] font-bold opacity-60 mt-1 uppercase">{{ sub.level }}</span>
                  <div v-if="newTeacher.assignedSubjectIds.includes(sub.id)" class="absolute top-2 right-2 h-2 w-2 bg-emerald-200 rounded-full"></div>
                </label>
              </div>
            </div>

            <div class="pt-10 flex gap-4">
              <button @click="showAddModal = false" class="flex-grow py-5 rounded-[1.5rem] bg-slate-900/70 border border-slate-700/60 text-[10px] font-black uppercase tracking-[0.3em] text-slate-200 hover:bg-slate-950 transition-colors">Abort</button>
              <button @click="handleAddTeacher" :disabled="creating || !newTeacher.displayName || (!!newTeacher.email && !isValidEmailAddress(newTeacher.email))" class="flex-[2.5] py-5 rounded-[1.5rem] nebula-gradient text-[10px] font-black uppercase tracking-[0.3em] text-white shadow-2xl shadow-nebula-500/30 disabled:opacity-50 group">
                <span v-if="!creating" class="flex items-center justify-center gap-3">
                  Commit Enrollment <UserPlus class="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </span>
                <span v-else class="flex items-center justify-center gap-3">
                  <Loader2 class="w-4 h-4 animate-spin" /> Synchronizing...
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <transition 
      enter-active-class="transition duration-500 ease-out"
      enter-from-class="opacity-0 scale-95"
      enter-to-class="opacity-100 scale-100"
      leave-active-class="transition duration-300 ease-in"
      leave-from-class="opacity-100 scale-100"
      leave-to-class="opacity-0 scale-95"
    >
      <div v-if="showEditModal" class="fixed inset-0 z-[100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="edit-teacher-title">
        <div class="absolute inset-0 bg-slate-950/60 backdrop-blur-xl transition-opacity" @click="showEditModal = false"></div>
        <div class="glass-card rounded-[2.5rem] md:rounded-[3rem] w-full max-w-2xl shadow-2xl relative z-10 border border-white/40 dark:border-slate-700/50 max-h-[95vh] flex flex-col">
          <div class="flex items-center justify-between p-6 md:p-8 pb-0 shrink-0">
            <div class="flex items-center gap-5">
              <div class="h-12 w-12 md:h-14 md:w-14 rounded-2xl bg-nebula-500/10 flex items-center justify-center text-nebula-500 border border-nebula-500/20">
                <Edit2 class="w-6 h-6 md:w-7 md:h-7" aria-hidden="true" />
              </div>
              <div>
                <h2 id="edit-teacher-title" class="text-2xl md:text-3xl font-black text-slate-900 dark:text-white tracking-tighter leading-none">Modify Info</h2>
                <p class="text-[10px] font-black text-nebula-500 uppercase tracking-[0.2em] mt-2">Update Faculty Metadata</p>
              </div>
            </div>
            <button @click="showEditModal = false" class="h-10 w-10 md:h-12 md:w-12 rounded-xl bg-slate-900/60 border border-slate-700/60 text-slate-200 flex items-center justify-center hover:bg-rose-500 hover:text-white transition-all" aria-label="Close Modal">
              <X class="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
          
          <div class="flex flex-col flex-1 min-h-0" v-if="editingTeacher">
            <div class="overflow-y-auto px-6 md:px-8 py-6 md:py-8 space-y-6 md:space-y-8">
              <div class="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8">
                <div class="space-y-2 group">
                  <label for="edit-username" class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4 group-focus-within:text-nebula-500 transition-colors">Faculty Identifier</label>
                  <div class="relative">
                    <input id="edit-username" :value="editingTeacher.username" disabled type="text" class="w-full px-8 py-4 md:py-5 bg-slate-900/60 border border-slate-700/60 rounded-[1.5rem] text-sm font-black text-slate-300 outline-none cursor-not-allowed italic" />
                    <Lock class="absolute right-6 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-300" aria-hidden="true" />
                  </div>
                </div>

                <div class="space-y-2">
                  <label for="edit-display-name" class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Updated Display Name</label>
                  <input id="edit-display-name" v-model="editingTeacher.displayName" type="text" class="w-full px-8 py-4 md:py-5 bg-slate-900/60 border border-slate-700/60 rounded-[1.5rem] text-sm font-bold text-white focus:bg-slate-950 focus:border-nebula-500/30 outline-none transition-all" />
                </div>
              </div>
              
              <div class="space-y-2">
                <label for="edit-email" class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Updated Official Email</label>
                <input id="edit-email" v-model="editingTeacher.email" type="email" class="w-full px-8 py-4 md:py-5 bg-slate-900/60 border border-slate-700/60 rounded-[1.5rem] text-sm font-bold text-white focus:bg-slate-950 focus:border-nebula-500/30 outline-none transition-all" />
              </div>

              <!-- Department Selection -->
              <div class="space-y-3">
                <label class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Operational Department</label>
                <div class="grid grid-cols-2 gap-4 p-2 bg-slate-900/50 rounded-[2rem] border border-slate-700/60">
                  <button 
                    @click="editingTeacher.department = 'Primary/Nursery'"
                    :class="editingTeacher.department === 'Primary/Nursery' ? 'nebula-gradient text-white shadow-xl shadow-nebula-500/20' : 'text-slate-200 hover:bg-slate-800/80'"
                    class="py-4 rounded-[1.5rem] text-[10px] font-black uppercase tracking-[0.2em] transition-all"
                  >Primary/Nursery</button>
                  <button 
                    @click="editingTeacher.department = 'Secondary'"
                    :class="editingTeacher.department === 'Secondary' ? 'nebula-gradient text-white shadow-xl shadow-nebula-500/20' : 'text-slate-200 hover:bg-slate-800/80'"
                    class="py-4 rounded-[1.5rem] text-[10px] font-black uppercase tracking-[0.2em] transition-all"
                  >Secondary</button>
                </div>
              </div>

              <!-- Role Selection (for Secondary) -->
              <div v-if="editingTeacher.department === 'Secondary'" class="space-y-3 animate-slide-up">
                <label class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Academic Specialization</label>
                <div class="grid grid-cols-3 gap-3">
                  <button 
                    v-for="role in ['Form Teacher', 'Subject Teacher', 'Dual Role']" 
                    :key="role"
                    @click="editingTeacher.roleType = role"
                    :class="editingTeacher.roleType === role ? 'bg-nebula-500 text-white shadow-lg' : 'bg-slate-900/60 text-slate-200 border border-slate-700/60 hover:bg-slate-800/80'"
                    class="py-4 rounded-2xl text-[9px] font-black uppercase tracking-[0.1em] transition-all"
                  >{{ role }}</button>
                </div>
              </div>

              <!-- Class Assignment - Always shown for Primary/Nursery, conditional for Secondary -->
              <div v-if="editingTeacher.department === 'Primary/Nursery' || (editingTeacher.department === 'Secondary' && (editingTeacher.roleType === 'Form Teacher' || editingTeacher.roleType === 'Dual Role'))" class="space-y-3 animate-slide-up">
                <label class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Form Class Governance</label>
                <p class="text-[10px] text-slate-500 ml-4">Select one or more classes this teacher will oversee as form teacher.</p>
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-56 overflow-y-auto p-6 bg-slate-900/30 rounded-[2.5rem] border border-slate-700/60 scrollbar-premium">
                  <label v-for="cls in filteredEditClasses" :key="cls.id" class="relative flex items-center gap-3 p-4 rounded-2xl cursor-pointer transition-all" :class="[editingTeacher.formClassIds.includes(cls.id) ? 'bg-nebula-500 text-white shadow-xl shadow-nebula-500/20' : 'bg-slate-900/60 text-slate-200 hover:bg-slate-800/80 border border-slate-700/60']">
                    <input type="checkbox" :value="cls.id" v-model="editingTeacher.formClassIds" class="hidden" />
                    <span class="text-[10px] font-black uppercase tracking-widest leading-tight">{{ cls.name }}</span>
                    <div v-if="editingTeacher.formClassIds.includes(cls.id)" class="absolute top-2 right-2 h-2 w-2 bg-white rounded-full"></div>
                  </label>
                  <p v-if="filteredEditClasses.length === 0" class="col-span-full text-xs text-slate-400">No classes available for this department.</p>
                </div>
              </div>

              <!-- Automated Subject Assignment -->
              <div v-if="editingTeacher.roleType === 'Subject Teacher' || editingTeacher.roleType === 'Dual Role'" class="space-y-4 animate-slide-up">
                <label class="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400 ml-4">Curriculum Specializations</label>
                <div v-if="editingTeacher.department === 'Primary/Nursery'" class="p-8 bg-nebula-500/[0.03] rounded-[2.5rem] border border-nebula-500/20 relative overflow-hidden">
                  <div class="absolute -right-10 -bottom-10 h-32 w-32 bg-nebula-500 blur-[60px] opacity-10"></div>
                  <p class="text-[11px] font-black text-nebula-500 uppercase tracking-[0.3em] flex items-center gap-3 mb-4">
                    <div class="h-1.5 w-1.5 rounded-full bg-nebula-500 animate-pulse"></div>
                    Master Instructor Curriculum
                  </p>
                  <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                     <div v-for="sub in filteredEditSubjects" :key="sub.id" class="flex items-center gap-3 p-3 bg-slate-900/60 rounded-xl border border-slate-700/60">
                       <div class="w-1.5 h-1.5 rounded-full bg-emerald-500"></div>
                       <span class="text-[10px] font-extrabold text-slate-200 uppercase tracking-tight">{{ sub.name }}</span>
                     </div>
                  </div>
                </div>
                <div v-else class="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-56 overflow-y-auto p-6 bg-slate-900/30 rounded-[2.5rem] border border-slate-700/60 scrollbar-premium">
                  <label v-for="sub in filteredEditSubjects" :key="sub.id" class="relative flex flex-col p-4 rounded-2xl cursor-pointer group transition-all" :class="[editingTeacher.assignedSubjectIds.includes(sub.id) ? 'bg-emerald-500 text-white shadow-xl shadow-emerald-500/20' : 'bg-slate-900/60 text-slate-200 hover:bg-emerald-900/20 border border-slate-700/60']">
                    <input type="checkbox" :value="sub.id" v-model="editingTeacher.assignedSubjectIds" class="hidden" />
                    <span class="text-[10px] font-black uppercase tracking-widest leading-tight">{{ sub.name }}</span>
                    <span class="text-[8px] font-bold opacity-60 mt-1 uppercase">{{ sub.level }}</span>
                    <div v-if="editingTeacher.assignedSubjectIds.includes(sub.id)" class="absolute top-2 right-2 h-2 w-2 bg-emerald-200 rounded-full"></div>
                  </label>
                </div>
              </div>
            </div>

            <div class="shrink-0 border-t border-slate-700/50 p-6 md:p-8 flex gap-4">
              <button @click="showEditModal = false" class="flex-grow py-4 md:py-5 rounded-[1.5rem] bg-slate-900/60 border border-slate-700/60 text-[10px] font-black uppercase tracking-[0.3em] text-white hover:bg-slate-800 transition-colors">Abort</button>
              <button @click="handleUpdateTeacher" :disabled="creating" class="flex-[2.5] py-4 md:py-5 rounded-[1.5rem] nebula-gradient text-[10px] font-black uppercase tracking-[0.3em] text-white shadow-2xl shadow-nebula-500/30">
                {{ creating ? 'Synchronizing...' : 'Apply Updates' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </transition>

    <div
      v-if="credentialNotice"
      class="fixed inset-0 z-[120] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="teacher-credentials-title"
    >
      <button
        class="absolute inset-0 bg-[#1B2A4A]/85 backdrop-blur-xl"
        aria-label="Close credentials dialog"
        @click="credentialNotice = null"
      ></button>
      <section class="relative w-full max-w-xl rounded-3xl border border-[#C9A84C]/25 bg-[#0B1220] p-6 shadow-2xl sm:p-8">
        <button
          class="absolute right-4 top-4 rounded-lg p-2 text-slate-400 transition hover:text-white"
          aria-label="Close credentials dialog"
          @click="credentialNotice = null"
        >
          <X class="h-5 w-5" />
        </button>
        <div class="mb-6 pr-8">
          <p class="text-[9px] font-black uppercase tracking-[0.3em] text-amber-300">Email delivery failed</p>
          <h2 id="teacher-credentials-title" class="mt-2 text-xl font-black text-white">Copy the teacher’s temporary login</h2>
          <p class="mt-2 text-sm text-slate-300">
            {{ credentialNotice.displayName }} · {{ credentialNotice.email }}
          </p>
          <p class="mt-3 rounded-xl border border-amber-400/20 bg-amber-950/30 p-3 text-xs leading-relaxed text-amber-100">
            {{ credentialNotice.emailError }}
          </p>
        </div>

        <div class="space-y-4">
          <label class="block">
            <span class="mb-2 block text-[10px] font-bold uppercase tracking-widest text-slate-400">Teacher code</span>
            <span class="flex gap-2">
              <input
                :value="credentialNotice.username"
                readonly
                class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 font-mono text-white"
              />
              <button
                class="flex items-center gap-2 rounded-xl border border-slate-700 px-4 text-xs font-bold text-white transition hover:border-amber-300"
                @click="copyCredential(credentialNotice.username, 'username')"
              >
                <Check v-if="copiedCredential === 'username'" class="h-4 w-4" />
                <Copy v-else class="h-4 w-4" />
                {{ copiedCredential === 'username' ? 'Copied' : 'Copy' }}
              </button>
            </span>
          </label>
          <label class="block">
            <span class="mb-2 block text-[10px] font-bold uppercase tracking-widest text-slate-400">Temporary password</span>
            <span class="flex gap-2">
              <input
                :value="credentialNotice.temporaryPassword"
                readonly
                class="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 font-mono text-white"
              />
              <button
                class="flex items-center gap-2 rounded-xl border border-slate-700 px-4 text-xs font-bold text-white transition hover:border-amber-300"
                @click="copyCredential(credentialNotice.temporaryPassword, 'password')"
              >
                <Check v-if="copiedCredential === 'password'" class="h-4 w-4" />
                <Copy v-else class="h-4 w-4" />
                {{ copiedCredential === 'password' ? 'Copied' : 'Copy' }}
              </button>
            </span>
          </label>
          <p v-if="credentialCopyError" class="text-xs text-amber-200">{{ credentialCopyError }}</p>
          <p class="text-xs leading-relaxed text-slate-400">
            Share these details privately. The teacher should sign in and change the temporary password immediately.
            This password is shown only now; use <strong class="text-slate-200">Resend Credentials</strong> to generate another if needed.
          </p>
        </div>

        <button
          class="mt-6 w-full rounded-xl bg-amber-400 px-5 py-3 text-xs font-black uppercase tracking-widest text-slate-950 transition hover:bg-amber-300"
          @click="credentialNotice = null"
        >
          Done
        </button>
      </section>
    </div>
  </div>
</template>
<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity 0.3s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

/* Custom scrollbar for subject list */
::-webkit-scrollbar { width: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: #e2e8f0; border-radius: 3px; }
.dark ::-webkit-scrollbar-thumb { background: #334155; }
</style>
