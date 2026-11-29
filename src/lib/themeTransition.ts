import './themeTransition.css'

export interface ThemeTransitionOrigin { x: number; y: number }
interface ThemeTransitionOptions {
  dark: boolean
  origin?: ThemeTransitionOrigin
  update: () => void
}

let cancelActive: (() => void) | undefined
const duration = 480
const random = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return value - Math.floor(value)
}

// A short trail follows the circular reveal. Precompute the particle positions
// and draw at CSS pixel resolution to keep the effect light on high-DPI screens.
function makeElectricField(width: number, height: number, dark: boolean, center: ThemeTransitionOrigin, radius: number) {
  const canvas = document.createElement('canvas')
  canvas.className = 'theme-electric-field'
  canvas.setAttribute('aria-hidden', 'true')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  const points = Array.from({ length: 140 }, (_, index) => {
    const x = random(index) * width
    const y = random(index + 872) * height
    return {
      x, y,
      distance: Math.hypot(x - center.x, y - center.y) / radius,
      size: 1 + random(index + 94) * 2,
    }
  })
  let frame = 0
  let start: number | undefined
  if (context) context.fillStyle = dark ? '#b4a2ff' : '#ac6700'

  const draw = (now: number) => {
    if (!context) return
    start ??= now
    const progress = Math.min(1, (now - start) / duration)
    const edge = progress < .5 ? progress * 1.4 : .7 + (progress - .5) * .6
    context.clearRect(0, 0, width, height)
    for (const { x, y, distance, size } of points) {
      const opacity = Math.min(1, (edge - distance + .06) * 10, (distance - edge + .26) * 4, (1 - progress) * 8)
      if (opacity <= 0) continue
      context.globalAlpha = opacity
      context.fillRect(x, y, size, size)
    }
    if (progress < 1) frame = requestAnimationFrame(draw)
  }
  return { canvas, start: () => { frame = requestAnimationFrame(draw) }, stop: () => cancelAnimationFrame(frame) }
}

export function runThemeTransition({ dark, origin, update }: ThemeTransitionOptions) {
  // Finish the prior transition before creating another; its cleanup must never
  // remove the next transition's styles or leave an old snapshot over the page.
  cancelActive?.()
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !document.startViewTransition) {
    update()
    return
  }

  const width = window.innerWidth, height = window.innerHeight
  const center = origin ?? { x: width - 50, y: 40 }
  const radius = Math.max(Math.hypot(center.x, center.y), Math.hypot(width - center.x, center.y), Math.hypot(center.x, height - center.y), Math.hypot(width - center.x, height - center.y)) + 4
  const root = document.documentElement
  const field = makeElectricField(width, height, dark, center, radius)
  let cancelled = false
  let updated = false
  const animations: Animation[] = []
  root.classList.add('theme-electric-transition')

  const apply = () => { if (!updated) { updated = true; update() } }
  const transition = document.startViewTransition(() => {
    if (cancelled) return
    apply()
    document.body.append(field.canvas)
  })
  const cleanup = () => {
    field.stop()
    field.canvas.remove()
    // A skipped transition can settle after the next transition has started.
    if (cancelActive !== cancel) return
    root.classList.remove('theme-electric-transition')
    cancelActive = undefined
  }
  const cancel = () => {
    cancelled = true
    apply()
    transition.skipTransition()
    animations.forEach(animation => animation.cancel())
    cleanup()
  }
  cancelActive = cancel

  void transition.ready.then(() => {
    if (cancelled) return
    const reveal = [0, .7, 1].map((fraction, index) => ({
      clipPath: `circle(${radius * fraction}px at ${center.x}px ${center.y}px)`,
      offset: index / 2,
    }))
    // Both snapshots stay fully opaque. Only the mask reveals the new palette;
    // disabling the browser's default crossfade avoids full-page flashes.
    animations.push(root.animate(reveal, { duration, easing: 'linear', fill: 'both', pseudoElement: '::view-transition-new(root)' }))
    animations.push(root.animate([{ opacity: 1 }, { opacity: 1 }], { duration, fill: 'both', pseudoElement: '::view-transition-new(theme-electric)' }))
    field.start()
  }).catch(() => { apply() /* Unsupported snapshots still commit the chosen theme. */ })
  void transition.finished.then(cleanup, cleanup)
}
