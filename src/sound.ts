// 効果音。音のファイルは使わず、その場で鳴らす。
let ctx: AudioContext | null = null
/** スマホは最初に画面へ触れるまで音を出せないので、触れたときに準備する */
export function unlockSound() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state !== 'running') void ctx.resume()
  } catch { /* 音が出せない端末では無音のまま続ける */ }
}
function note(freq: number, at: number, len: number, type: OscillatorType = 'triangle', vol = 0.35) {
  if (!ctx || ctx.state !== 'running') return
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  const t = ctx.currentTime + at
  o.type = type
  o.frequency.value = freq
  g.gain.setValueAtTime(vol, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + len)
  o.connect(g).connect(ctx.destination)
  o.start(t)
  o.stop(t + len)
}
export const sounds = {
  start: () => { note(523, 0, 0.15); note(784, 0.15, 0.35) },
  tick: () => note(880, 0, 0.08, 'square', 0.12),
  timeUp: () => { for (const i of [0, 1, 2]) note(988, i * 0.22, 0.2, 'square', 0.25) },
  result: () => [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.12, 0.4)),
  win: () => [523, 523, 523, 698, 880, 1047].forEach((f, i) => note(f, i * 0.16, 0.5)),
}
