<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
// Granular Babylon.js imports (never the root barrel) so only the modules this
// lab needs are bundled and the PWA precache size stays under control.
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera'
import { Engine } from '@babylonjs/core/Engines/engine'
import { PointerEventTypes } from '@babylonjs/core/Events/pointerEvents'
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight'
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight'
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture'
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { Scene } from '@babylonjs/core/scene'
import { useTheme } from '../../composables/useTheme'

const props = withDefaults(
  defineProps<{
    subjectName?: string
    level?: string
    height?: number
    interactive?: boolean
  }>(),
  {
    subjectName: '',
    level: '',
    height: 420,
    interactive: true
  }
)

type LabKind = 'geometry' | 'pendulum' | 'molecule' | 'solar'

// Keyword picker: the lab model adapts to whichever subject is selected.
const resolveKind = (name: string): LabKind => {
  const n = String(name || '').toLowerCase()
  if (n.includes('math')) return 'geometry'
  if (n.includes('physic')) return 'pendulum'
  if (n.includes('chem')) return 'molecule'
  if (n.includes('bio') || n.includes('agric') || n.includes('science') || n.includes('geograph')) return 'solar'
  return 'geometry'
}

const kind = computed<LabKind>(() => resolveKind(props.subjectName))

const LAB_META: Record<LabKind, { title: string; domain: string; subtitle: string; hint: string }> = {
  geometry: {
    title: 'Shape Lab',
    domain: 'Mathematics',
    subtitle: 'Interactive solids with live volume & surface area',
    hint: 'Drag to rotate • resize the solid and watch the numbers change'
  },
  pendulum: {
    title: 'Pendulum Lab',
    domain: 'Physics',
    subtitle: 'Length, gravity and the period of a swing',
    hint: 'Drag to rotate • change the length or gravity to move the period'
  },
  molecule: {
    title: 'Molecule Lab',
    domain: 'Chemistry',
    subtitle: 'Atoms, bonds and molar mass in 3D',
    hint: 'Drag to rotate • switch molecules to compare their shapes'
  },
  solar: {
    title: 'Earth & Space Lab',
    domain: 'Science',
    subtitle: 'Planets, orbits and orbital periods',
    hint: 'Drag to rotate • click a planet, slow the clock to read it'
  }
}

const meta = computed(() => LAB_META[kind.value])

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------
const params = reactive({
  shape: 'cube' as 'cube' | 'cylinder' | 'cone' | 'sphere' | 'pyramid',
  sx: 2,
  sy: 2,
  sz: 2,
  r: 1.3,
  h: 2.6,
  length: 2,
  gravity: 9.81,
  amplitude: 32,
  species: 'H2O' as 'H2O' | 'CO2' | 'CH4' | 'O2',
  fill: false,
  speed: 1,
  showOrbits: true,
  selectedPlanet: 2
})

// ---------------------------------------------------------------------------
// Educational read-outs (real formulas, computed in JS)
// ---------------------------------------------------------------------------
const geometryReadout = computed(() => {
  const PI = Math.PI
  const s = params
  let title = ''
  let volume = 0
  let area = 0
  if (s.shape === 'cube') {
    title = 'Cuboid'
    volume = s.sx * s.sy * s.sz
    area = 2 * (s.sx * s.sy + s.sy * s.sz + s.sx * s.sz)
  } else if (s.shape === 'cylinder') {
    title = 'Cylinder'
    volume = PI * s.r * s.r * s.h
    area = 2 * PI * s.r * s.r + 2 * PI * s.r * s.h
  } else if (s.shape === 'cone') {
    title = 'Cone'
    volume = (PI * s.r * s.r * s.h) / 3
    area = PI * s.r * (s.r + Math.sqrt(s.r * s.r + s.h * s.h))
  } else if (s.shape === 'sphere') {
    title = 'Sphere'
    volume = (4 / 3) * PI * Math.pow(s.r, 3)
    area = 4 * PI * s.r * s.r
  } else {
    title = 'Square pyramid'
    const a = s.sx
    volume = (a * a * s.h) / 3
    area = a * a + 2 * a * Math.sqrt((a / 2) * (a / 2) + s.h * s.h)
  }
  return { title, volume, area }
})

const pendulumReadout = computed(() => {
  const L = Math.max(0.1, params.length)
  const g = Math.max(0.5, params.gravity)
  const period = 2 * Math.PI * Math.sqrt(L / g)
  return { period, frequency: 1 / period }
})

const MOLE_META: Record<string, { name: string; formula: string; mass: number; angle: string; atoms: number }> = {
  H2O: { name: 'Water', formula: 'H2O', mass: 18.02, angle: '104.5°', atoms: 3 },
  CO2: { name: 'Carbon dioxide', formula: 'CO2', mass: 44.01, angle: '180°', atoms: 3 },
  CH4: { name: 'Methane', formula: 'CH4', mass: 16.04, angle: '109.5°', atoms: 5 },
  O2: { name: 'Oxygen', formula: 'O2', mass: 32.0, angle: 'double bond', atoms: 2 }
}

const PLANETS = [
  { name: 'Mercury', dist: 3.0, size: 0.34, speed: 4.15, color: '#a8a29e', diameterKm: 4879, periodYr: 0.24 },
  { name: 'Venus', dist: 4.1, size: 0.5, speed: 1.62, color: '#fbbf24', diameterKm: 12104, periodYr: 0.62 },
  { name: 'Earth', dist: 5.3, size: 0.55, speed: 1.0, color: '#3b82f6', diameterKm: 12742, periodYr: 1.0 },
  { name: 'Mars', dist: 6.6, size: 0.42, speed: 0.53, color: '#ef4444', diameterKm: 6779, periodYr: 1.88 },
  { name: 'Jupiter', dist: 8.7, size: 1.05, speed: 0.084, color: '#d6b48a', diameterKm: 139820, periodYr: 11.86 },
  { name: 'Saturn', dist: 10.5, size: 0.9, speed: 0.034, color: '#eab308', diameterKm: 116460, periodYr: 29.45 }
]

const readoutMetrics = computed<{ label: string; value: string }[]>(() => {
  if (kind.value === 'geometry') {
    const g = geometryReadout.value
    return [
      { label: 'Solid', value: g.title },
      { label: 'Volume', value: `${g.volume.toFixed(2)} u³` },
      { label: 'Surface area', value: `${g.area.toFixed(2)} u²` }
    ]
  }
  if (kind.value === 'pendulum') {
    const p = pendulumReadout.value
    return [
      { label: 'Length', value: `${params.length.toFixed(2)} m` },
      { label: 'Period (T)', value: `${p.period.toFixed(2)} s` },
      { label: 'Frequency', value: `${p.frequency.toFixed(2)} Hz` }
    ]
  }
  if (kind.value === 'molecule') {
    const m = MOLE_META[params.species]
    return [
      { label: 'Molecule', value: m.name },
      { label: 'Molar mass', value: `${m.mass.toFixed(2)} g/mol` },
      { label: 'Bond angle', value: m.angle }
    ]
  }
  const p = PLANETS[params.selectedPlanet]
  return [
    { label: 'Planet', value: p.name },
    { label: 'Diameter', value: `${p.diameterKm.toLocaleString()} km` },
    { label: 'Orbital period', value: `${p.periodYr} yr` }
  ]
})

// ---------------------------------------------------------------------------
// Babylon scene
// ---------------------------------------------------------------------------
const canvasRef = ref<HTMLCanvasElement | null>(null)
const hostRef = ref<HTMLDivElement | null>(null)
const supported = ref(true)
const { isDark } = useTheme()

let engine: Engine | null = null
let scene: Scene | null = null
let camera: ArcRotateCamera | null = null
let modelRoot: TransformNode | null = null
let resizeObserver: ResizeObserver | null = null

let clock = 0
let pend: { pivot: TransformNode } | null = null
let orbits: { node: TransformNode; dist: number; speed: number }[] = []

const reduceMotion =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false

const stageColor = () => (isDark.value ? new Color4(0.03, 0.06, 0.12, 1) : new Color4(0.95, 0.97, 1, 1))
const labelHex = () => (isDark.value ? '#e2e8f0' : '#0f2a44')

function hasWebGL(): boolean {
  try {
    const probe = document.createElement('canvas')
    return !!(window.WebGLRenderingContext && (probe.getContext('webgl') || probe.getContext('experimental-webgl')))
  } catch {
    return false
  }
}

function solidMaterial(name: string, hex: string, emissive = false): StandardMaterial {
  const m = new StandardMaterial(name, scene as Scene)
  const c = Color3.FromHexString(hex)
  m.diffuseColor = c
  m.specularColor = new Color3(0.14, 0.14, 0.2)
  if (emissive) m.emissiveColor = c
  return m
}

// Billboarded text label rendered to a texture (no HTML overlay needed).
function textLabel(text: string, hex = labelHex()): Mesh {
  const dt = new DynamicTexture('label-tex', { width: 512, height: 128 }, scene as Scene, false)
  dt.hasAlpha = true
  dt.drawText(text, null, 84, 'bold 62px "Segoe UI", system-ui, sans-serif', hex, 'transparent', true)
  const m = new StandardMaterial('label-mat', scene as Scene)
  m.diffuseTexture = dt
  m.opacityTexture = dt
  m.emissiveColor = Color3.White()
  m.disableLighting = true
  m.backFaceCulling = false
  const plane = MeshBuilder.CreatePlane('label', { width: 1.5, height: 0.375 }, scene as Scene)
  plane.material = m
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL
  plane.isPickable = false
  return plane
}

function clearModel() {
  if (modelRoot) modelRoot.dispose(false, true)
  modelRoot = null
  pend = null
  orbits = []
}

// --- individual labs -------------------------------------------------------
const SOLID_HEX = '#0284c7'

function buildGeometry() {
  const root = new TransformNode('geom-root', scene as Scene)
  modelRoot = root
  let mesh: Mesh
  if (params.shape === 'cylinder') {
    mesh = MeshBuilder.CreateCylinder('solid', { diameter: params.r * 2, height: params.h, tessellation: 48 }, scene as Scene)
  } else if (params.shape === 'cone') {
    mesh = MeshBuilder.CreateCylinder('solid', { diameterTop: 0, diameterBottom: params.r * 2, height: params.h, tessellation: 48 }, scene as Scene)
  } else if (params.shape === 'sphere') {
    mesh = MeshBuilder.CreateSphere('solid', { diameter: params.r * 2, segments: 32 }, scene as Scene)
  } else if (params.shape === 'pyramid') {
    mesh = MeshBuilder.CreateCylinder('solid', { diameterTop: 0, diameterBottom: params.sx * Math.SQRT2, height: params.h, tessellation: 4 }, scene as Scene)
  } else {
    mesh = MeshBuilder.CreateBox('solid', { width: params.sx, height: params.sy, depth: params.sz }, scene as Scene)
  }
  mesh.material = solidMaterial('solid-mat', SOLID_HEX)
  mesh.parent = root

  const grid = MeshBuilder.CreateGround('grid', { width: 12, height: 12, subdivisions: 12 }, scene as Scene)
  const gridMat = solidMaterial('grid-mat', isDark.value ? '#334155' : '#dbeafe')
  gridMat.wireframe = true
  grid.material = gridMat
  grid.isPickable = false
  grid.parent = root
}

function buildPendulum() {
  const root = new TransformNode('pend-root', scene as Scene)
  modelRoot = root

  const beam = MeshBuilder.CreateBox('beam', { width: 4, height: 0.16, depth: 0.6 }, scene as Scene)
  beam.material = solidMaterial('beam-mat', '#475569')
  beam.position = new Vector3(0, 2.3, 0)
  beam.parent = root

  const pivot = new TransformNode('pivot', scene as Scene)
  pivot.position = new Vector3(0, 2.3, 0)
  pivot.parent = root
  pend = { pivot }

  const rod = MeshBuilder.CreateCylinder('rod', { diameter: 0.06, height: params.length, tessellation: 12 }, scene as Scene)
  rod.material = solidMaterial('rod-mat', '#64748b')
  rod.position = new Vector3(0, -params.length / 2, 0)
  rod.isPickable = false
  rod.parent = pivot

  const bob = MeshBuilder.CreateSphere('bob', { diameter: 0.62, segments: 24 }, scene as Scene)
  bob.material = solidMaterial('bob-mat', '#f59e0b')
  bob.position = new Vector3(0, -params.length, 0)
  bob.parent = pivot
}

const ELEMENTS: Record<string, { hex: string; radius: number }> = {
  H: { hex: '#e2e8f0', radius: 0.3 },
  O: { hex: '#e8463a', radius: 0.44 },
  C: { hex: '#3f3f46', radius: 0.52 },
  N: { hex: '#3b82f6', radius: 0.46 }
}

const MOLECULES: Record<string, { atoms: { el: string; pos: [number, number, number] }[]; bonds: [number, number][] }> = {
  H2O: {
    atoms: [
      { el: 'O', pos: [0, 0, 0] },
      { el: 'H', pos: [0.85, 0.62, 0] },
      { el: 'H', pos: [-0.85, 0.62, 0] }
    ],
    bonds: [
      [0, 1],
      [0, 2]
    ]
  },
  CO2: {
    atoms: [
      { el: 'C', pos: [0, 0, 0] },
      { el: 'O', pos: [1.25, 0, 0] },
      { el: 'O', pos: [-1.25, 0, 0] }
    ],
    bonds: [
      [0, 1],
      [0, 2]
    ]
  },
  CH4: {
    atoms: [
      { el: 'C', pos: [0, 0, 0] },
      { el: 'H', pos: [0.72, 0.72, 0.72] },
      { el: 'H', pos: [-0.72, -0.72, 0.72] },
      { el: 'H', pos: [-0.72, 0.72, -0.72] },
      { el: 'H', pos: [0.72, -0.72, -0.72] }
    ],
    bonds: [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4]
    ]
  },
  O2: {
    atoms: [
      { el: 'O', pos: [-0.68, 0, 0] },
      { el: 'O', pos: [0.68, 0, 0] }
    ],
    bonds: [[0, 1]]
  }
}

function buildMolecule() {
  const root = new TransformNode('mole-root', scene as Scene)
  modelRoot = root

  const scale = 1.7
  const def = MOLECULES[params.species]
  const grow = params.fill ? 1.9 : 1
  const centers = def.atoms.map((a) => new Vector3(a.pos[0] * scale, a.pos[1] * scale, a.pos[2] * scale))

  if (!params.fill) {
    for (const [i, j] of def.bonds) {
      const tube = MeshBuilder.CreateTube(
        'bond',
        { path: [centers[i], centers[j]], radius: 0.09, tessellation: 12 },
        scene as Scene
      )
      tube.material = solidMaterial('bond-mat', '#94a3b8')
      tube.isPickable = false
      tube.parent = root
    }
  }

  def.atoms.forEach((a, i) => {
    const el = ELEMENTS[a.el]
    const atom = MeshBuilder.CreateSphere('atom', { diameter: el.radius * 2 * grow, segments: 24 }, scene as Scene)
    atom.material = solidMaterial('atom-mat', el.hex, a.el === 'C')
    atom.position = centers[i]
    atom.parent = root

    const label = textLabel(a.el)
    label.position = centers[i].add(new Vector3(0, el.radius * grow + 0.34, 0))
    label.scaling = new Vector3(0.8, 0.8, 0.8)
    label.parent = root
  })
}

function buildSolar() {
  const root = new TransformNode('solar-root', scene as Scene)
  modelRoot = root

  const sun = MeshBuilder.CreateSphere('sun', { diameter: 2.4, segments: 32 }, scene as Scene)
  sun.material = solidMaterial('sun-mat', '#f59e0b', true)
  sun.isPickable = false
  sun.parent = root

  PLANETS.forEach((p, i) => {
    const node = new TransformNode('planet-node', scene as Scene)
    node.parent = root
    orbits.push({ node, dist: p.dist, speed: p.speed })

    const planet = MeshBuilder.CreateSphere(`planet-${i}`, { diameter: p.size * 2, segments: 24 }, scene as Scene)
    planet.material = solidMaterial(`planet-mat-${i}`, p.color)
    planet.metadata = { planetIndex: i }
    planet.parent = node

    if (p.name === 'Saturn') {
      const ring = MeshBuilder.CreateTorus('ring', { diameter: p.size * 2.6, thickness: 0.12, tessellation: 64 }, scene as Scene)
      ring.material = solidMaterial('ring-mat', '#ca8a04')
      ring.isPickable = false
      ring.parent = node
    }

    const label = textLabel(p.name)
    label.position = new Vector3(0, p.size + 0.62, 0)
    label.parent = node
  })

  if (params.showOrbits) {
    for (const p of PLANETS) {
      const orbit = MeshBuilder.CreateTorus('orbit', { diameter: p.dist * 2, thickness: 0.015, tessellation: 96 }, scene as Scene)
      const om = solidMaterial('orbit-mat', isDark.value ? '#1e3a5f' : '#cfe6fb')
      om.emissiveColor = Color3.FromHexString(isDark.value ? '#1e3a5f' : '#cfe6fb')
      orbit.material = om
      orbit.isPickable = false
      orbit.parent = root
    }
  }
}

function rebuild() {
  if (!scene || !camera) return
  clearModel()
  clock = 0
  if (kind.value === 'geometry') buildGeometry()
  else if (kind.value === 'pendulum') buildPendulum()
  else if (kind.value === 'molecule') buildMolecule()
  else buildSolar()

  const radius = kind.value === 'solar' ? 20 : kind.value === 'molecule' ? 7 : 9
  camera.radius = radius
  camera.lowerRadiusLimit = kind.value === 'solar' ? 8 : 3.5
  camera.upperRadiusLimit = kind.value === 'solar' ? 42 : 24
}

function update(dt: number) {
  if (!modelRoot) return
  if (!reduceMotion) clock += dt

  if (kind.value === 'geometry') {
    if (!reduceMotion) modelRoot.rotation.y += dt * 0.35
  } else if (kind.value === 'pendulum' && pend) {
    const omega = Math.sqrt(params.gravity / Math.max(0.1, params.length))
    const amp = (params.amplitude * Math.PI) / 180
    pend.pivot.rotation.z = amp * Math.sin(omega * clock)
  } else if (kind.value === 'molecule') {
    if (!reduceMotion) modelRoot.rotation.y += dt * 0.5
  } else if (kind.value === 'solar') {
    for (const o of orbits) {
      const angle = clock * o.speed * 0.4
      o.node.position = new Vector3(Math.cos(angle) * o.dist, 0, Math.sin(angle) * o.dist)
    }
  }
}

function handlePick() {
  if (!scene) return
  const pick = scene.pick(scene.pointerX, scene.pointerY)
  const index = (pick?.pickedMesh?.metadata as { planetIndex?: number } | null)?.planetIndex
  if (typeof index === 'number') params.selectedPlanet = index
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------
onMounted(() => {
  if (!canvasRef.value || !hasWebGL()) {
    supported.value = false
    return
  }
  try {
    engine = new Engine(canvasRef.value, true, { preserveDrawingBuffer: false, stencil: true })
    scene = new Scene(engine)
    scene.clearColor = stageColor()

    camera = new ArcRotateCamera('lab-cam', -Math.PI / 2, Math.PI / 2.7, 9, Vector3.Zero(), scene)
    camera.wheelDeltaPercentage = 0.02
    camera.pinchDeltaPercentage = 0.02
    camera.panningSensibility = 0
    if (props.interactive) camera.attachControl(canvasRef.value, true)

    const hemi = new HemisphericLight('lab-hemi', new Vector3(0.2, 1, 0.2), scene)
    hemi.intensity = 0.9
    const dir = new DirectionalLight('lab-dir', new Vector3(-1, -2, -1), scene)
    dir.intensity = 0.65

    scene.onPointerObservable.add((info) => {
      if (info.type === PointerEventTypes.POINTERPICK) handlePick()
    })

    rebuild()

    engine.runRenderLoop(() => {
      if (engine && scene) {
        update(engine.getDeltaTime() / 1000)
        scene.render()
      }
    })

    resizeObserver = new ResizeObserver(() => engine?.resize())
    if (hostRef.value) resizeObserver.observe(hostRef.value)
  } catch {
    supported.value = false
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  clearModel()
  scene?.dispose()
  engine?.dispose()
  scene = null
  engine = null
  camera = null
})

// Rebuild whenever the subject (lab type) or a model-shaping control changes.
watch(
  () => [kind.value, params.shape, params.sx, params.sy, params.sz, params.r, params.h, params.species, params.fill, params.length, params.showOrbits] as const,
  () => rebuild()
)

// Orbit visibility and theme can update in place without a rebuild.
watch(
  () => params.showOrbits,
  () => {
    if (kind.value === 'solar') rebuild()
  }
)

watch(isDark, () => {
  if (scene) scene.clearColor = stageColor()
  rebuild()
})
</script>

<template>
  <div class="overflow-hidden rounded-2xl border-2 border-[#BAE6FD] bg-white shadow-sm">
    <!-- Header -->
    <div class="flex items-start justify-between gap-3 border-b border-sky-100 p-4 sm:p-5">
      <div class="min-w-0">
        <h3 class="text-base font-black text-[#0C4A6E]">{{ meta.title }}</h3>
        <p class="mt-0.5 truncate text-xs font-semibold text-slate-600">
          {{ subjectName }}<span v-if="level"> • {{ level }}</span> • {{ meta.subtitle }}
        </p>
      </div>
      <span class="shrink-0 rounded-full border border-sky-300 bg-sky-100 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-[#0C4A6E]">
        {{ meta.domain }}
      </span>
    </div>

    <!-- 3D stage -->
    <div
      ref="hostRef"
      class="relative"
      :style="{ height: height + 'px', background: isDark ? '#080f1c' : '#f1f6fe' }"
    >
      <canvas
        v-if="supported"
        ref="canvasRef"
        class="block h-full w-full"
        style="touch-action: none"
      ></canvas>
      <div v-else class="flex h-full items-center justify-center px-6 text-center text-sm font-semibold text-slate-500">
        3D preview isn’t available on this device — the data below still works.
      </div>
      <div
        v-if="supported"
        class="pointer-events-none absolute bottom-2 left-2 max-w-[85%] rounded-full bg-white/85 px-3 py-1 text-[10px] font-bold text-slate-600"
      >
        {{ meta.hint }}
      </div>
    </div>

    <!-- Live read-outs -->
    <div class="grid grid-cols-1 gap-px border-t border-sky-100 bg-sky-100 sm:grid-cols-3">
      <div v-for="metric in readoutMetrics" :key="metric.label" class="bg-white p-3">
        <p class="text-[10px] font-black uppercase tracking-wider text-slate-500">{{ metric.label }}</p>
        <p class="mt-0.5 text-sm font-black text-[#0C4A6E]">{{ metric.value }}</p>
      </div>
    </div>

    <!-- Controls -->
    <div class="space-y-4 border-t border-sky-100 bg-sky-50/50 p-4 sm:p-5">
      <!-- Geometry -->
      <template v-if="kind === 'geometry'">
        <div class="flex flex-wrap gap-2">
          <button
            v-for="shape in (['cube', 'cylinder', 'cone', 'sphere', 'pyramid'] as const)"
            :key="shape"
            type="button"
            class="rounded-xl border-2 px-3 py-1.5 text-xs font-black uppercase tracking-wider transition"
            :class="params.shape === shape ? 'border-sky-600 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-sky-400'"
            @click="params.shape = shape"
          >
            {{ shape === 'cube' ? 'Cuboid' : shape }}
          </button>
        </div>

        <div v-if="params.shape === 'cube'" class="grid gap-4 sm:grid-cols-3">
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">Width ({{ params.sx.toFixed(1) }})</span>
            <input v-model.number="params.sx" type="range" min="0.5" max="4" step="0.1" class="w-full accent-sky-700" />
          </label>
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">Height ({{ params.sy.toFixed(1) }})</span>
            <input v-model.number="params.sy" type="range" min="0.5" max="4" step="0.1" class="w-full accent-sky-700" />
          </label>
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">Depth ({{ params.sz.toFixed(1) }})</span>
            <input v-model.number="params.sz" type="range" min="0.5" max="4" step="0.1" class="w-full accent-sky-700" />
          </label>
        </div>

        <div v-else-if="params.shape === 'sphere'" class="max-w-md">
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">Radius ({{ params.r.toFixed(1) }})</span>
            <input v-model.number="params.r" type="range" min="0.4" max="2.2" step="0.1" class="w-full accent-sky-700" />
          </label>
        </div>

        <div v-else class="grid gap-4 sm:grid-cols-2">
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">
              {{ params.shape === 'pyramid' ? 'Base side' : 'Radius' }} ({{ params.shape === 'pyramid' ? params.sx.toFixed(1) : params.r.toFixed(1) }})
            </span>
            <input
              v-if="params.shape === 'pyramid'"
              v-model.number="params.sx"
              type="range"
              min="0.6"
              max="4"
              step="0.1"
              class="w-full accent-sky-700"
            />
            <input v-else v-model.number="params.r" type="range" min="0.4" max="2.2" step="0.1" class="w-full accent-sky-700" />
          </label>
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">Height ({{ params.h.toFixed(1) }})</span>
            <input v-model.number="params.h" type="range" min="0.6" max="4" step="0.1" class="w-full accent-sky-700" />
          </label>
        </div>
      </template>

      <!-- Pendulum -->
      <template v-else-if="kind === 'pendulum'">
        <div class="grid gap-4 sm:grid-cols-3">
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">Length ({{ params.length.toFixed(2) }} m)</span>
            <input v-model.number="params.length" type="range" min="0.5" max="3.5" step="0.05" class="w-full accent-sky-700" />
          </label>
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">Gravity ({{ params.gravity.toFixed(1) }} m/s²)</span>
            <input v-model.number="params.gravity" type="range" min="1.6" max="20" step="0.1" class="w-full accent-sky-700" />
          </label>
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">Amplitude ({{ params.amplitude }}°)</span>
            <input v-model.number="params.amplitude" type="range" min="5" max="60" step="1" class="w-full accent-sky-700" />
          </label>
        </div>
        <p class="text-xs font-semibold text-slate-600">
          Try it: doubling the length makes the period √2 times longer — gravity changes it too, but the mass never does.
        </p>
      </template>

      <!-- Molecule -->
      <template v-else-if="kind === 'molecule'">
        <div class="flex flex-wrap gap-2">
          <button
            v-for="species in (['H2O', 'CO2', 'CH4', 'O2'] as const)"
            :key="species"
            type="button"
            class="rounded-xl border-2 px-3 py-1.5 text-xs font-black uppercase tracking-wider transition"
            :class="params.species === species ? 'border-sky-600 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-sky-400'"
            @click="params.species = species"
          >
            {{ MOLE_META[species].formula }}
          </button>
        </div>
        <label class="flex cursor-pointer items-center gap-3">
          <input v-model="params.fill" type="checkbox" class="h-4 w-4 accent-sky-700" />
          <span class="text-xs font-bold text-slate-700">Space-filling view (shows atom size, hides bonds)</span>
        </label>
      </template>

      <!-- Solar -->
      <template v-else>
        <div class="grid gap-4 sm:grid-cols-2">
          <label class="block space-y-1.5">
            <span class="text-[11px] font-black uppercase tracking-wider text-slate-600">Orbit speed ({{ params.speed.toFixed(2) }}×)</span>
            <input v-model.number="params.speed" type="range" min="0" max="3" step="0.05" class="w-full accent-sky-700" />
          </label>
          <label class="flex cursor-pointer items-end gap-3 pb-1">
            <input v-model="params.showOrbits" type="checkbox" class="h-4 w-4 accent-sky-700" />
            <span class="text-xs font-bold text-slate-700">Show orbit paths</span>
          </label>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="(planet, index) in PLANETS"
            :key="planet.name"
            type="button"
            class="rounded-full border-2 px-3 py-1 text-[11px] font-black transition"
            :class="params.selectedPlanet === index ? 'border-sky-600 bg-sky-700 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-sky-400'"
            @click="params.selectedPlanet = index"
          >
            {{ planet.name }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>
