<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
// Granular imports (instead of the @babylonjs/core root barrel) so only the
// modules this chart actually needs are bundled.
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
    items: { label: string; value: number; color?: string }[]
    /** Canvas height in pixels. */
    height?: number
  }>(),
  { height: 320 }
)

// Brand palette used to colour each slice and its legend swatch.
const PALETTE = [0x10b981, 0x3b82f6, 0xf59e0b, 0x64748b, 0xef4444, 0x0284c7, 0x0ea5e9]

const canvasEl = ref<HTMLCanvasElement | null>(null)
const total = computed(() => props.items.reduce((sum, item) => sum + (item.value || 0), 0))

function swatch(index: number): string {
  return props.items[index]?.color || `#${PALETTE[index % PALETTE.length].toString(16).padStart(6, '0')}`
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
  const totalValue = total.value || 1
  const radius = 2.4
  const thickness = 0.6
  let startAngle = 0

  props.items.forEach((item, i) => {
    const fraction = (item.value || 0) / totalValue
    if (fraction <= 0) return

    // A cylinder whose arc cuts a wedge out of the disc → a solid 3D pie slice.
    const slice = MeshBuilder.CreateCylinder(
      `slice-${i}`,
      { height: thickness, diameter: radius * 2, tessellation: 64, arc: fraction, enclose: true },
      target
    )
    slice.rotation.y = startAngle
    startAngle += fraction * Math.PI * 2

    const material = new StandardMaterial(`slice-mat-${i}`, target)
    material.diffuseColor = Color3.FromHexString(swatch(i))
    material.specularColor = new Color3(0.25, 0.25, 0.25)
    slice.material = material
  })

  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), target)
  hemi.intensity = 0.9
  const key = new DirectionalLight('key', new Vector3(-0.4, -1, -0.6), target)
  key.intensity = 0.85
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

  camera = new ArcRotateCamera('cam', -Math.PI / 2, 0.85, 12, Vector3.Zero(), scene)
  camera.lowerRadiusLimit = 6
  camera.upperRadiusLimit = 26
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
