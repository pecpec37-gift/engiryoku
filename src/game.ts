// ゲームのルール（画面にも通信にも依存しない部分）
import themesJson from './data/themes.json'

export type Theme = { id: string; word: string; options: string[] }
export const THEMES: Theme[] = themesJson
export const themeById = (id: string): Theme =>
  THEMES.find((t) => t.id === id) ?? { id, word: '（お題が見つかりません）', options: ['―'] }

export type Settings = {
  maxPlayers: number; themes: number; actSec: number; voteSec: number
  point: number; actorMult: number; sound: boolean; gesture: boolean
}
export const DEFAULT_SETTINGS: Settings = {
  maxPlayers: 10, themes: 2, actSec: 30, voteSec: 20, point: 1, actorMult: 1, sound: true, gesture: false,
}

export type Phase = 'ready' | 'acting' | 'voting' | 'result'
export type Room = {
  hostId: string; createdAt: number; status: 'lobby' | 'playing' | 'final'
  members: Record<string, string> // uid → 名前（途中で抜けた人も残る）
  active: string[] // いま参加している人
  settings: Settings; gameNo: number; order: string[]; themeIds: string[]; used: string[]
  turn: number; phase: Phase; phaseAt: number; voted: string[]
}
/** 1回の演技の記録。発表後に全員が読める */
export type TurnRecord = { cardAt: number | null; votes: Record<string, number> }

export const actorOf = (r: Room) => r.order[r.turn % r.order.length]
export const themeOf = (r: Room, turn = r.turn) => themeById(r.themeIds[Math.floor(turn / r.order.length)])
export const totalTurns = (r: Room) => r.order.length * r.themeIds.length
/** カードの番号は、サーバーが記録した時刻のミリ秒から決まる（だれも選べない） */
export const cardIndex = (at: number, optionCount: number) => at % optionCount
export const LETTERS = 'ABCDEFGH'

export const allVoted = (r: Room) => r.active.every((u) => u === actorOf(r) || r.voted.includes(u))
/** 次の演技の番号。もう残っていなければ null */
export function nextTurn(r: Room): number | null {
  for (let t = r.turn + 1; t < totalTurns(r); t++) if (r.active.includes(r.order[t % r.order.length])) return t
  return null
}
/** 発表が済んでいる演技の番号の一覧 */
export function revealedTurns(r: Room): number[] {
  if (r.status === 'lobby') return []
  const n = r.phase === 'result' ? r.turn + 1 : r.turn
  return Array.from({ length: n }, (_, i) => i)
}

/** 1回の演技の得点 */
export function scoreTurn(r: Room, turn: number, rec: TurnRecord) {
  const actor = r.order[turn % r.order.length]
  const gained: Record<string, number> = {}
  const answer = rec.cardAt === null ? null : cardIndex(rec.cardAt, themeOf(r, turn).options.length)
  const correct = answer === null ? [] : r.order.filter((u) => u !== actor && rec.votes[u] === answer)
  for (const u of correct) gained[u] = r.settings.point
  if (correct.length) gained[actor] = correct.length * r.settings.actorMult
  return { actor, answer, correct, gained }
}

export type Rank = { uid: string; name: string; score: number; rank: number }
/** 総合順位。同点は同じ順位（1位・1位・3位） */
export function ranking(r: Room, records: Record<number, TurnRecord>): Rank[] {
  const total: Record<string, number> = Object.fromEntries(r.order.map((u) => [u, 0]))
  for (const t of revealedTurns(r)) {
    if (!records[t]) continue
    for (const [u, p] of Object.entries(scoreTurn(r, t, records[t]).gained)) total[u] += p
  }
  const list = r.order.map((uid) => ({ uid, name: r.members[uid] ?? '？', score: total[uid], rank: 0 }))
  list.sort((a, b) => b.score - a.score)
  list.forEach((x, i) => { x.rank = i > 0 && list[i - 1].score === x.score ? list[i - 1].rank : i + 1 })
  return list
}

/** かたよりのない乱数（0以上n未満） */
export function randomInt(n: number): number {
  const limit = Math.floor(2 ** 32 / n) * n
  const buf = new Uint32Array(1)
  do crypto.getRandomValues(buf); while (buf[0] >= limit)
  return buf[0] % n
}
export function shuffle<T>(src: readonly T[]): T[] {
  const a = [...src]
  for (let i = a.length - 1; i > 0; i--) { const j = randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]] }
  return a
}
export const newRoomCode = () => String(100000 + randomInt(900000))
/** まだ使っていないお題を優先して選ぶ */
export function pickThemes(count: number, used: string[]): string[] {
  const ids = THEMES.map((t) => t.id)
  const fresh = shuffle(ids.filter((i) => !used.includes(i)))
  return [...fresh, ...shuffle(ids.filter((i) => used.includes(i)))].slice(0, count)
}
