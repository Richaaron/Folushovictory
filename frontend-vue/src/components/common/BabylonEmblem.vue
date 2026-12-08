<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
// Granular imports (instead of the @babylonjs/core root barrel) so only the
// modules this component actually needs are bundled.
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera'
import { Engine } from '@babylonjs/core/Engines/engine'
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight'
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight'
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial'
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder'
import { Scene } from '@babylonjs/core/scene'

const props = withDefaults(
  defineProps<{
    /** Optional caption rendered under the emblem. */
    label?: string
    /** Portal role — drives the core colour. */
    variant?: 'admin' | 'teacher' | 'parent' | 'student'
    height?: number
  }>(),
  { height: 180, variant: 'admin' }
)

const ROLE_COLORS: Record<string, string> = {
  admin: '#0284c7',
  teacher: '#10b981',
  parent: '#f59e0b',
  student: '#7c3aed'
}

const canvasEl = ref<HTMLCanvasElement | null>(null)

function supportsWebGL(): boolean {
  try {
    const probe = document.createElement('canvas')
    return !!(window.WebGLRenderingContext && (probe.getContext('webgl') || probe.getContext('experimental-webgl')))
  } catch {
    return false
  }
}

let engine: Engine | null = null
let scene: Scene | null = null
let camera: ArcRotateCamera | null = null
let resizeObserver: ResizeObserver | null = null
let core: any = null
let ringA: any = null
let ringB: any = null
let spinning = true
let lastTime = 0

function buildScene(target: Scene) {
  const roleColor = Color3.FromHexString(ROLE_COLORS[props.variant] || ROLE_COLORS.admin)
  const gold = new Color3(0.96, 0.7, 0.09)
  const sky = new Color3(0.01, 0.52, 0.78)

  const coreMat = new StandardMaterial('emblem-core-mat', target)
  coreMat.diffuseColor = roleColor
  coreMat.emissiveColor = roleColor.scale(0.25)
  coreMat.specularColor = new Color3(0.5, 0.5, 0.5)

  core = MeshBuilder.CreateIcoSphere('emblem-core', { radius: 1.05, subdivisions: 3, flat: false }, target)
  core.material = coreMat

  const goldMat = new StandardMaterial('emblem-gold-mat', target)
  goldMat.diffuseColor = gold
  goldMat.emissiveColor = gold.scale(0.2)

  const skyMat = new StandardMaterial('emblem-sky-mat', target)
  skyMat.diffuseColor = sky
  skyMat.emissiveColor = sky.scale(0.2)

  ringA = MeshBuilder.CreateTorus('emblem-ring-a', { diameter: 3.1, thickness: 0.14, tessellation: 64 }, target)
  ringA.material = goldMat
  ringA.rotation.x = Math.PI / 2.6

  ringB = MeshBuilder.CreateTorus('emblem-ring-b', { diameter: 2.3, thickness: 0.11, tessellation: 48 }, target)
  ringB.material = skyMat
  ringB.rotation.z = Math.PI / 3

  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), target)
  hemi.intensity = 0.95
  const key = new DirectionalLight('key', new Vector3(-0.5, -1, -0.6), target)
  key.intensity = 0.9
}

onMounted(() => {
  const canvas = canvasEl.value
  if (!canvas || !supportsWebGL()) return

  try {
    engine = new Engine(canvas, true, { alpha: true, preserveDrawingBuffer: false, stencil: false }, true)
  } catch {
    engine = null
    return
  }

  scene = new Scene(engine)
  scene.clearColor = new Color4(0, 0, 0, 0)

  camera = new ArcRotateCamera('cam', -Math.PI / 2, 1.15, 7.5, Vector3.Zero(), scene)

  buildScene(scene)

  resizeObserver = new ResizeObserver(() => engine?.resize())
  resizeObserver.observe(canvas)

  spinning = !window.matchMedia('(prefers-reduced-motion: reduce)').matches

  lastTime = performance.now()
  engine.runRenderLoop(() => {
    const now = performance.now()
    const dt = Math.min(0.05, (now - lastTime) / 1000)
    lastTime = now
    if (spinning) {
      if (camera) camera.alpha += dt * 0.5
      if (ringA) ringA.rotation.y += dt * 0.4
      if (ringB) ringB.rotation.y -= dt * 0.6
    }
    scene!.render()
  })
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  engine?.stopRenderLoop()
  scene?.dispose()
  engine?.dispose()

  engine = null
  scene = null
  camera = null
  core = null
  ringA = null
  ringB = null
})
</script>

<template>
  <div class="relative w-full" :style="{ height: `${height}px` }">
    <canvas ref="canvasEl" class="block h-full w-full" />
    <span
      v-if="label"
      class="pointer-events-none absolute inset-x-0 bottom-1 text-center text-[10px] font-black uppercase tracking-[0.2em] text-[#0C4A6E]/70"
    >
      {{ label }}
    </span>
  </div>
</template>
