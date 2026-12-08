<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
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
    /** One entry per axis (e.g. one per subject). Values are scaled against `max`. */
    items: { label: string; value: number }[]
    height?: number
    /** Value that maps to the outer edge of the radar. */
    max?: number
  }>(),
  { height: 320, max: 100 }
)

const canvasEl = ref<HTMLCanvasElement | null>(null)

const RADIUS = 2.6
const GRID_COLOR = new Color3(0.66, 0.85, 0.97)
const AXIS_COLOR = new Color3(0.55, 0.79, 0.94)
const DATA_COLOR = new Color3(0.96, 0.62, 0.04)

/** Maps axis index + ratio (0..1) to a point on the ground plane. */
function makePoint(count: number, index: number, ratio: number): Vector3 {
  const angle = (Math.PI * 2 * index) / count
  const radius = ratio * RADIUS
  return new Vector3(Math.sin(angle) * radius, 0, Math.cos(angle) * radius)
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
  const count = Math.max(3, props.items.length)
  const maxValue = props.max || 100

  // Concentric grid rings.
  const rings: Vector3[][] = []
  for (const level of [0.25, 0.5, 0.75, 1]) {
    const ring: Vector3[] = []
    for (let i = 0; i < count; i++) ring.push(makePoint(count, i, level))
    ring.push(ring[0])
    rings.push(ring)
  }
  const grid = MeshBuilder.CreateLineSystem('radar-grid', { lines: rings }, target)
  grid.color = GRID_COLOR

  // Axis spokes from the centre to the outer ring.
  const spokes: Vector3[][] = []
  for (let i = 0; i < count; i++) {
    spokes.push([Vector3.Zero(), makePoint(count, i, 1)])
  }
  const axes = MeshBuilder.CreateLineSystem('radar-axes', { lines: spokes }, target)
  axes.color = AXIS_COLOR

  // Data polygon.
  const dataPoints = props.items.map((item, i) => {
    const ratio = Math.max(0, Math.min(1, (item.value || 0) / maxValue))
    return makePoint(count, i, ratio)
  })
  if (dataPoints.length) {
    const outline = MeshBuilder.CreateLines('radar-data', { points: [...dataPoints, dataPoints[0]] }, target)
    outline.color = DATA_COLOR

    const vertexMat = new StandardMaterial('radar-vertex-mat', target)
    vertexMat.emissiveColor = DATA_COLOR
    vertexMat.diffuseColor = DATA_COLOR
    dataPoints.forEach((point, i) => {
      const node = MeshBuilder.CreateSphere(`radar-vertex-${i}`, { diameter: 0.16, segments: 8 }, target)
      node.position = new Vector3(point.x, 0.02, point.z)
      node.material = vertexMat
    })
  }

  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), target)
  hemi.intensity = 0.9
  const key = new DirectionalLight('key', new Vector3(-0.4, -1, -0.6), target)
  key.intensity = 0.7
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

  camera = new ArcRotateCamera('cam', -Math.PI / 2, 0.5, 9, Vector3.Zero(), scene)
  camera.lowerRadiusLimit = 5
  camera.upperRadiusLimit = 20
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
    if (camera && autoSpin && !dragging) camera.alpha += dt * 0.2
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
        v-for="item in items"
        :key="item.label"
        class="flex items-center gap-2 text-xs font-bold text-slate-700"
      >
        <span class="inline-block h-3 w-3 rounded-sm bg-amber-500" />
        <span>{{ item.label }}</span>
        <span class="font-black text-[#0C4A6E]">{{ item.value }}</span>
      </li>
    </ul>
  </div>
</template>
