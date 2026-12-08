<script setup lang="ts">
import { defineAsyncComponent } from 'vue'
import Navbar from '../components/common/Navbar.vue'
import MobileBottomNav from '../components/common/MobileBottomNav.vue'
import { LayoutDashboard } from 'lucide-vue-next'
import { useAuthStore } from '../stores/authStore'

const BabylonBackground = defineAsyncComponent(() => import('../components/common/BabylonBackground.vue'))

const authStore = useAuthStore()
const menuItems = [
  { name: 'My Results & Subjects', icon: LayoutDashboard, route: '/student' }
]
</script>

<template>
  <div class="min-h-screen flex flex-col bg-transparent text-[#0F172A] antialiased">
    <BabylonBackground class="pointer-events-none fixed inset-0 print:hidden" variant="light" :particle-count="120" :intensity="0.5" />
    <Navbar portal="Student" :username="authStore.user?.displayName || authStore.user?.username || 'Student'" :menuItems="menuItems" />
    <main class="relative z-10 flex-grow p-3 sm:p-5 lg:p-6 overflow-x-hidden max-w-7xl mx-auto w-full pb-24 lg:pb-6">
      <router-view v-slot="{ Component }">
        <transition name="fade" mode="out-in">
          <component :is="Component" />
        </transition>
      </router-view>
    </main>

    <!-- Mobile Native Bottom App Bar -->
    <MobileBottomNav portal="Student" :username="authStore.user?.displayName || authStore.user?.username || 'Student'" />
  </div>
</template>

<style scoped>
.fade-enter-active, .fade-leave-active { transition: opacity 0.15s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
