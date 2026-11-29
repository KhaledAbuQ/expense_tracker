import './themeTransition.css'

export interface ThemeTransitionOrigin { x: number; y: number }
interface ThemeTransitionOptions {
  dark: boolean
  origin?: ThemeTransitionOrigin
  update: () => void
}

let cancelActive: (() => void) | undefined
const duration = 760
const revealEnd = .88
const random = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return value - Math.floor(value)
}

// Draw the sparks at CSS-pixel resolution so high-DPI screens do not multiply
// the amount of canvas work during the reveal.
function makeElectricField(width: number, height: number, dark: boolean, center: ThemeTransitionOrigin, radius: number) {
  const canvas = document.createElement('canvas')
  canvas.className = 'theme-electric-field'
  canvas.setAttribute('aria-hidden', 'true')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (context) {
    context.fillStyle = dark ? '#c6b6ff' : '#f5b83e'
    context.strokeStyle = dark ? '#ae95ff' : '#d99022'
    context.lineWidth = .85
  }
  const spacing = Math.max(36, Math.sqrt(width * height / 235))
  const columns = Math.ceil(width / spacing) + 1
  const rows = Math.ceil(height / spacing) + 1
  const points = Array.from({ length: columns * rows }, (_, i) => {
    const x = (i % columns + random(i) * .9) * spacing
    const y = (Math.floor(i / columns) + random(i + 872) * .9) * spacing
    const distance = Math.hypot(x - center.x, y - center.y)
    const seed = random(i + 94)
    const trail = (8 + seed * 16) / Math.max(1, distance)
    return { x, y, arrival: distance / radius * revealEnd, seed, tailX: x - (x - center.x) * trail, tailY: y - (y - center.y) * trail }
  })
  let frame = 0
  let start = 0
  let lastDraw = -Infinity
  const draw = (now: number) => {
    if (!context) return
    if (!start) start = now
    const progress = Math.min(1, (now - start) / duration)
    if (progress < 1) frame = requestAnimationFrame(draw)
    if (progress < 1 && now - lastDraw < 1000 / 35) return
    lastDraw = now
    context.clearRect(0, 0, width, height)
    for (const point of points) {
      const age = progress - point.arrival
      const opacity = Math.max(0, Math.min(1, (age + .09) * 15, (.22 - age) * 6, (1 - progress) * 9))
      if (!opacity) continue
      const size = 1 + point.seed * 1.6
      context.globalAlpha = opacity
      context.beginPath()
      context.arc(point.x, point.y, size, 0, Math.PI * 2)
      context.fill()
      if (point.seed > .38) {
        context.globalAlpha *= .48
        context.beginPath()
        context.moveTo(point.tailX, point.tailY)
        context.lineTo(point.x, point.y)
        context.stroke()
      }
    }
    context.globalAlpha = 1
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
  const radius = Math.hypot(Math.max(center.x, width - center.x), Math.max(center.y, height - center.y)) + 8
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
    const position = `${center.x}px ${center.y}px`
    const covered = `circle(${radius}px at ${position})`
    const reveal: Keyframe[] = [
      { clipPath: `circle(0px at ${position})` },
      { clipPath: covered, offset: revealEnd },
      { clipPath: covered },
    ]
    // Both snapshots stay fully opaque. Only the mask reveals the new palette;
    // disabling the browser's default crossfade avoids full-page flashes.
    animations.push(root.animate(reveal, { duration, easing: 'linear', fill: 'both', pseudoElement: '::view-transition-new(root)' }))
    animations.push(root.animate([{ opacity: 1 }, { opacity: 1 }], { duration, fill: 'both', pseudoElement: '::view-transition-new(theme-electric)' }))
    field.start()
  }).catch(() => { apply() /* Unsupported snapshots still commit the chosen theme. */ })
  void transition.finished.then(cleanup, cleanup)
}
