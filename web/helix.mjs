// Orthographic projection of two twisted strands. Draw once at display resolution.
export function helix(canvas) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  let seed = 9034
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const noise = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(rand() * Math.PI * 2)
  const dpr = 2
  canvas.width = 760 * dpr
  canvas.height = 380 * dpr
  ctx.scale(dpr, dpr)
  ctx.translate(399, 183)
  ctx.rotate(-0.53)
  ctx.globalCompositeOperation = 'lighter'
  function dot(x, y, r, light) {
    ctx.globalAlpha = Math.min(1, light)
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#22ffba'
  for (let i = 0; i < 2600; i++)
    dot(rand() * 920 - 460, noise() * 104, rand() * 0.95 + 0.16, rand() ** 2 * 0.95 + 0.05)
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 9400; i++) {
      const x = rand() * 940 - 470
      const t = x / 77 + 0.55
      const z = sign * Math.cos(t)
      const y = sign * 86 * Math.sin(t)
      const w = rand() < 0.86 ? 6 : 20
      ctx.fillStyle = z > 0 ? '#2fffb0' : '#0bd4ac'
      dot(
        x + noise() * w,
        y + noise() * w,
        0.35 + rand() ** 2 * (1 + 0.36 * z),
        (0.1 + rand() ** 2 * 0.88) * (0.8 + z * 0.3),
      )
    }
    for (let i = 0; i < 3400; i++) {
      const x = rand() * 940 - 470
      const t = x / 77 + 0.55
      const z = sign * Math.cos(t)
      const y = sign * 86 * Math.sin(t)
      ctx.fillStyle = z > 0 ? '#8cffd2' : '#26e2b1'
      dot(
        x + noise() * 1.7,
        y + noise() * 1.6,
        0.38 + rand() * 0.83,
        (0.16 + rand() * 0.62) * (0.76 + z * 0.3),
      )
    }
  }
  for (let x = -440; x < 460; x += 29) {
    const t = x / 77 + 0.55
    for (let k = 0; k < 110; k++) {
      const i = rand() * 2 - 1
      ctx.fillStyle = '#28edb4'
      dot(
        x + noise() * 1.65,
        i * 86 * Math.sin(t) + noise() * 1.7,
        0.3 + rand() * 0.84,
        (rand() * 0.8 + 0.24) * (0.9 + i * Math.cos(t) * 0.32),
      )
    }
  }
  ctx.resetTransform()
  ctx.globalAlpha = 0.88
  ctx.filter = 'blur(8px)'
  ctx.drawImage(canvas, 0, 0)
}
