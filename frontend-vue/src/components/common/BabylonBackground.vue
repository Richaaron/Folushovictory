<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
// Granular imports (instead of the @babylonjs/core root barrel) so only the
// modules this background actually needs are bundled — keeps the lazy 3D chunk
// well under Workbox's precache limit.
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera'
import { Engine } from '@babylonjs/core/Engines/engine'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture'
import { Color4 } from '@babylonjs/core/Maths/math.color'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { ParticleSystem } from '@babylonjs/core/Particles/particleSystem'
import { Scene } from '@babylonjs/core/scene'

const props = withDefaults(
  defineProps<{
    /** Number of drifting light particles in the field. */
    particleCount?: number
    /** Overall opacity of the particle layer (0–1). */
    intensity?: number
    /** Drift the field as the host section scrolls through the viewport. */
    scrollReactive?: boolean
    /** `dark` = additive glow for dark backgrounds; `light` = standard blend for pale ones. */
    variant?: 'dark' | 'light'
  }>(),
  {
    particleCount: 160,
    intensity: 0.9,
    scrollReactive: false,
    variant: 'dark'
  }
)

const canvasEl = ref<HTMLCanvasElement | null>(null)

let engine: Engine | null = null
let scene: Scene | null = null
let camera: ArcRotateCamera | null = null
let particles: ParticleSystem | null = null
let glow: DynamicTexture | null = null
let resizeObserver: ResizeObserver | null = null

const BASE_ALPHA = -Math.PI / 2
const BASE_BETA = Math.PI / 2

let elapsed = 0
let lastTime = 0
let alphaOffset = 0
let betaOffset = 0
let targetAlphaOffset = 0
let targetBetaOffset = 0
let scrollTarget = 0
let scrollProgress = 0
let motionEnabled = true

function supportsWebGL(): boolean {
  try {
    const probe = document.createElement('canvas')
    return !!(window.WebGLRenderingContext && (probe.getContext('webgl') || probe.getContext('experimental-webgl')))
  } catch {
    return false
  }
}

function makeGlowTexture(target: Scene): DynamicTexture {
  const size = 64
  const texture = new DynamicTexture('glow', { width: size, height: size }, target, false)
  const ctx = texture.getContext()
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
  gradient.addColorStop(0, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.55)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)
  texture.hasAlpha = true
  texture.update()
  return texture
}

function buildParticles(target: Scene) {
  const light = props.variant === 'light'
  const ps = new ParticleSystem('field', props.particleCount, target)

  glow = makeGlowTexture(target)
  ps.particleTexture = glow

  ps.emitter = Vector3.Zero()
  ps.minEmitBox = new Vector3(-7, -4.5, -4)
  ps.maxEmitBox = new Vector3(7, 4.5, 4)

  // Static field — no gravity and no launch power, so particles simply hang in place.
  ps.gravity = new Vector3(0, 0, 0)
  ps.minEmitPower = 0
  ps.maxEmitPower = 0
  ps.updateSpeed = 0.005

  const alpha = light ? props.intensity * 0.9 : props.intensity
  ps.color1 = new Color4(0.01, 0.52, 0.78, alpha)
  ps.color2 = new Color4(0.96, 0.62, 0.04, alpha)
  ps.colorDead = new Color4(0, 0, 0, 0)

  // Sizes tuned so the field reads clearly on the pale Sky-Blue/Gold background
  // (the previous values were barely perceptible).
  ps.minSize = light ? 0.32 : 0.22
  ps.maxSize = light ? 0.8 : 0.55
  ps.minLifeTime = 4
  ps.maxLifeTime = 8
  ps.emitRate = Math.max(1, props.particleCount / 6)
  ps.blendMode = light ? ParticleSystem.BLENDMODE_STANDARD : ParticleSystem.BLENDMODE_ADD

  ps.start()
  particles = ps
}

function handlePointerMove(event: PointerEvent) {
  targetAlphaOffset = ((event.clientX / window.innerWidth) * 2 - 1) * 0.25
  targetBetaOffset = ((event.clientY / window.innerHeight) * 2 - 1) * 0.15
}

function handleScroll() {
  const canvas = canvasEl.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  const viewport = window.innerHeight || 1
  // 0 when the section is just entering from the bottom, 1 when it has fully passed the top.
  const progress = Math.min(1, Math.max(0, (viewport - rect.top) / (viewport + rect.height)))
  scrollTarget = progress * 2 - 1
}

function update(dt: number) {
  if (!camera) return

  if (motionEnabled) {
    elapsed += dt
    alphaOffset += (targetAlphaOffset - alphaOffset) * 0.04
    betaOffset += (targetBetaOffset - betaOffset) * 0.04
    scrollProgress += (scrollTarget - scrollProgress) * 0.06
  }

  camera.alpha = BASE_ALPHA + elapsed * 0.03 + alphaOffset
  camera.beta = BASE_BETA + betaOffset - scrollProgress * 0.15
  camera.radius = 14 - Math.abs(scrollProgress) * 1.5
}

onMounted(() => {
  const canvas = canvasEl.value
  if (!canvas || !supportsWebGL()) return

  try {
    engine = new Engine(canvas, true, { alpha: true, preserveDrawingBuffer: false, stencil: false }, true)
  } catch {
    // Context creation can still fail (disabled GPU, sandbox) — degrade gracefully.
    engine = null
    return
  }

  scene = new Scene(engine)
  scene.clearColor = new Color4(0, 0, 0, 0)

  camera = new ArcRotateCamera('cam', BASE_ALPHA, BASE_BETA, 14, Vector3.Zero(), scene)

  buildParticles(scene)

  resizeObserver = new ResizeObserver(() => engine?.resize())
  resizeObserver.observe(canvas)

  motionEnabled = !window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (props.scrollReactive && motionEnabled) {
    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
  }
  if (motionEnabled) {
    window.addEventListener('pointermove', handlePointerMove, { passive: true })
  }

  lastTime = performance.now()
  engine.runRenderLoop(() => {
    const now = performance.now()
    const dt = Math.min(0.05, (now - lastTime) / 1000)
    lastTime = now
    update(dt)
    scene!.render()
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', handlePointerMove)
  window.removeEventListener('scroll', handleScroll)
  resizeObserver?.disconnect()

  engine?.stopRenderLoop()
  particles?.dispose()
  glow?.dispose()
  scene?.dispose()
  engine?.dispose()

  engine = null
  scene = null
  camera = null
  particles = null
  glow = null
})
</script>

<template>
  <canvas ref="canvasEl" aria-hidden="true" class="block h-full w-full" />
</template>
