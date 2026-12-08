<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
// Granular imports (instead of the @babylonjs/core root barrel) so only the
// modules this chart actually needs are bundled — keeps the lazy 3D chunk well
// under Workbox's precache limit.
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
    items: { label: string; value: number }[]
    /** Canvas height in pixels. */
    height?: number
  }>(),
  { height: 320 }
)

// Brand palette used to colour each bar and its legend swatch.
const PALETTE = [0x0284c7, 0x0ea5e9, 0x38bdf8, 0xf59e0b, 0xd97706, 0x0369a1]

const canvasEl = ref<HTMLCanvasElement | null>(null)

const maxValue = computed(() => Math.max(1, ...props.items.map((item) => item.value)))

function swatch(index: number): string {
  return `#${PALETTE[index % PALETTE.length].toString(16).padStart(6, '0')}`
}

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
let autoSpin = true
let dragging = false
let lastTime = 0

function buildScene(target: Scene) {
  const items = props.items
  const count = Math.max(1, items.length)
  const spacing = 1.25
  const maxBarHeight = 6
  const max = maxValue.value

  items.forEach((item, i) => {
    const barHeight = Math.max(0.05, (item.value / max) * maxBarHeight)
    const box = MeshBuilder.CreateBox(`bar-${i}`, { width: 0.7, height: barHeight, depth: 0.7 }, target)
    box.position = new Vector3((i - (count - 1) / 2) * spacing, barHeight / 2, 0)

    const material = new StandardMaterial(`bar-mat-${i}`, target)
    material.diffuseColor = Color3.FromHexString(swatch(i))
    material.specularColor = new Color3(0.2, 0.2, 0.2)
    box.material = material
  })

  // Grid lines on the floor beneath the bars.
  const half = Math.max(3, (count * spacing) / 2 + 1)
  const lines: Vector3[][] = []
  for (let x = -half; x <= half; x += 1) {
    lines.push([new Vector3(x, 0, -half), new Vector3(x, 0, half)])
  }
  for (let z = -half; z <= half; z += 1) {
    lines.push([new Vector3(-half, 0, z), new Vector3(half, 0, z)])
  }
  const grid = MeshBuilder.CreateLineSystem('grid', { lines }, target)
  grid.color = new Color3(0.49, 0.83, 0.99)

  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), target)
  hemi.intensity = 0.85
  const key = new DirectionalLight('key', new Vector3(-0.5, -1, -0.7), target)
  key.intensity = 0.9
}

function handlePointerDown() {
  dragging = true
}
function handlePointerUp() {
  dragging = false
}

onMounted(() => {
  const canvas = canvasEl.value
  if (!canvas || !supportsWebGL()) return

  try {
    engine = new Engine(canvas, true, { alpha: true, preserveDrawingBuffer: true, stencil: true }, true)
  } catch {
    engine = null
    return
  }

  scene = new Scene(engine)
  scene.clearColor = new Color4(0, 0, 0, 0)

  camera = new ArcRotateCamera('cam', -Math.PI / 2 + 0.6, Math.PI / 3, 16, new Vector3(0, 2, 0), scene)
  camera.lowerRadiusLimit = 8
  camera.upperRadiusLimit = 34
  camera.attachControl(canvas, true)

  buildScene(scene)

  resizeObserver = new ResizeObserver(() => engine?.resize())
  resizeObserver.observe(canvas)

  autoSpin = !window.matchMedia('(prefers-reduced-motion: reduce)').matches

  canvas.addEventListener('pointerdown', handlePointerDown)
  canvas.addEventListener('pointerup', handlePointerUp)
  canvas.addEventListener('pointercancel', handlePointerUp)

  lastTime = performance.now()
  engine.runRenderLoop(() => {
    const now = performance.now()
    const dt = Math.min(0.05, (now - lastTime) / 1000)
    lastTime = now
    if (camera && autoSpin && !dragging) camera.alpha += dt * 0.25
    scene!.render()
  })
})

onBeforeUnmount(() => {
  const canvas = canvasEl.value
  canvas?.removeEventListener('pointerdown', handlePointerDown)
  canvas?.removeEventListener('pointerup', handlePointerUp)
  canvas?.removeEventListener('pointercancel', handlePointerUp)
  resizeObserver?.disconnect()

  engine?.stopRenderLoop()
  scene?.dispose()
  engine?.dispose()

  engine = null
  scene = null
  camera = null
})
</script>

<template>
  <div class="w-full">
    <div class="relative w-full overflow-hidden rounded-xl" :style="{ height: `${height}px` }">
      <canvas ref="canvasEl" class="block h-full w-full cursor-grab touch-none active:cursor-grabbing" />
    </div>

    <ul class="mt-4 flex flex-wrap gap-x-5 gap-y-2">
      <li
        v-for="(item, index) in items"
        :key="item.label"
        class="flex items-center gap-2 text-xs font-bold text-slate-700"
      >
        <span class="inline-block h-3 w-3 rounded-sm" :style="{ backgroundColor: swatch(index) }" />
        <span>{{ item.label }}</span>
        <span class="font-black text-[#0C4A6E]">{{ item.value }}</span>
      </li>
    </ul>
  </div>
</template>
