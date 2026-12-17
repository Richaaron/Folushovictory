import { createRouter, createWebHashHistory } from 'vue-router'
import LandingView from '../views/LandingView.vue'
import LoginView from '../views/LoginView.vue'

const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'landing',
      component: LandingView
    },
    {
      path: '/login/:portal?',
      name: 'login',
      component: LoginView,
      props: true
    },
    {
      path: '/register/teacher',
      name: 'teacher-registration',
      component: () => import('../components/TeacherRegistrationForm.vue')
    },
    {
      path: '/forgot-password/:portal?',
      name: 'forgot-password',
      component: () => import('../views/ForgotPasswordView.vue'),
      props: true
    },
    {
      path: '/report/:studentId',
      name: 'student-report',
      component: () => import('../views/common/StudentReportView.vue'),
      props: true
    },
    {
      path: '/bulk-reports/:classId',
      name: 'bulk-reports',
      component: () => import('../views/common/BulkReportsView.vue'),
      props: true
    },
    {
      path: '/admin',
      component: () => import('../layouts/AdminLayout.vue'),
      children: [
        {
          path: '',
          name: 'admin-dashboard',
          component: () => import('../views/admin/AdminDashboard.vue')
        },
        {
          path: 'dashboard',
          component: () => import('../views/admin/AdminDashboard.vue')
        },
        {
          path: 'teachers',
          name: 'admin-teachers',
          component: () => import('../views/admin/TeacherManagement.vue')
        },
        {
          path: 'classes',
          name: 'admin-classes',
          component: () => import('../views/admin/ClassManagement.vue')
        },
        {
          path: 'students',
          name: 'admin-students',
          component: () => import('../views/admin/StudentManagement.vue')
        },
        {
          path: 'broadsheet',
          name: 'admin-broadsheet',
          component: () => import('../views/admin/MasterBroadsheet.vue')
        },
        {
          path: 'score-entry',
          name: 'admin-score-entry',
          component: () => import('../views/admin/AdminScoreEntry.vue')
        },
        {
          path: 'scores/:id',
          name: 'admin-scores',
          component: () => import('../views/teacher/ScoreEntryView.vue')
        },
        {
          path: 'settings',
          name: 'settings',
          component: () => import('../views/SettingsView.vue')
        }
      ]
    },
    {
      path: '/teacher',
      component: () => import('../layouts/TeacherLayout.vue'),
      children: [
        {
          path: '',
          name: 'teacher-dashboard',
          component: () => import('../views/teacher/TeacherDashboard.vue')
        },
        {
          path: 'dashboard',
          component: () => import('../views/teacher/TeacherDashboard.vue')
        },
        {
          path: 'activities',
          name: 'teacher-activities',
          component: () => import('../views/teacher/LearningActivitiesView.vue')
        },
        {
          path: 'scores/:id',
          name: 'teacher-scores',
          component: () => import('../views/teacher/ScoreEntryView.vue')
        },
        {
          path: 'form-class/:classId',
          name: 'teacher-form-class',
          component: () => import('../views/teacher/FormClassManagement.vue')
        },
        {
          path: 'broadsheet/:classId',
          name: 'teacher-broadsheet',
          component: () => import('../views/admin/MasterBroadsheet.vue')
        },
        {
          path: 'settings',
          name: 'teacher-settings',
          component: () => import('../views/SettingsView.vue')
        }
      ]
    },
    {
      path: '/parent',
      component: () => import('../layouts/ParentLayout.vue'),
      children: [
        {
          path: '',
          name: 'parent-dashboard',
          component: () => import('../views/parent/ParentDashboard.vue')
        },
        {
          path: 'dashboard',
          component: () => import('../views/parent/ParentDashboard.vue')
        },
        {
          path: 'settings',
          name: 'parent-settings',
          component: () => import('../views/SettingsView.vue')
        }
      ]
    },
    {
      path: '/student',
      component: () => import('../layouts/StudentLayout.vue'),
      children: [
        {
          path: '',
          name: 'student-dashboard',
          component: () => import('../views/student/StudentDashboard.vue')
        },
        {
          path: 'lab',
          name: 'student-lab',
          component: () => import('../views/student/SubjectLabView.vue')
        }
      ]
    }
  ]
})

router.onError((error) => {
  if (error.message.includes('Failed to fetch dynamically imported module') || error.message.includes('Importing a module script failed')) {
    window.location.reload()
  }
})

export default router
