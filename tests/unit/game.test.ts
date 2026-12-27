import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, THEMES, nextTurn, pickThemes, ranking, scoreTurn, shuffle, type Room } from '../../src/game'
import { parseConfig } from '../../src/db/firebase'

const room = (p: Partial<Room> = {}): Room => ({
  hostId: 'a', createdAt: 0, status: 'playing', members: { a: 'A', b: 'B', c: 'C', d: 'D' }, active: ['a', 'b', 'c', 'd'],
  settings: DEFAULT_SETTINGS, gameNo: 1, order: ['a', 'b', 'c', 'd'], themeIds: ['haa', 'ooi'], used: [],
  turn: 0, phase: 'result', phaseAt: 0, voted: [], ...p,
})
describe('お題データ', () => {
  it('10種類以上・設定4〜8個・idの重複なし', () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(10)
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length)
    for (const t of THEMES) {
      expect(t.options.length, t.word).toBeGreaterThanOrEqual(4)
      expect(t.options.length, t.word).toBeLessThanOrEqual(8)
      expect(new Set(t.options).size).toBe(t.options.length)
    }
  })
  it('使っていないお題を先に選ぶ', () => {
    const used = THEMES.slice(0, THEMES.length - 2).map((t) => t.id)
    const p = pickThemes(3, used)
    expect(new Set(p).size).toBe(3)
    expect(p.slice(0, 2).every((i) => !used.includes(i))).toBe(true)
  })
})
describe('得点と順位', () => {
  it('正解者1点・演技者は正解者の人数分・不正解と未回答は0点', () => {
    const s = scoreTurn(room(), 0, { cardAt: 1000 * 6 + 2, votes: { b: 0, c: (6002 % 6) } })
    expect(s.answer).toBe(2)
    expect(s.gained).toEqual({ c: 1, a: 1 })
  })
  it('演技者2倍', () => {
    const r = room({ settings: { ...DEFAULT_SETTINGS, actorMult: 2 } })
    expect(scoreTurn(r, 0, { cardAt: 0, votes: { b: 0, c: 0, d: 1 } }).gained).toEqual({ b: 1, c: 1, a: 4 })
  })
  it('同点は同じ順位で、次の順位はとばす', () => {
    const r = ranking(room(), { 0: { cardAt: 0, votes: { b: 0, c: 0, d: 0 } } })
    expect(r.map((x) => [x.uid, x.score, x.rank])).toEqual([['a', 3, 1], ['b', 1, 2], ['c', 1, 2], ['d', 1, 2]])
  })
  it('発表前の演技は点に入らない', () => {
    expect(ranking(room({ phase: 'voting' }), { 0: { cardAt: 0, votes: { b: 0 } } }).every((x) => x.score === 0)).toBe(true)
  })
})
it('抜けた人の番はとばす', () => {
  expect(nextTurn(room({ active: ['a', 'd'] }))).toBe(3)
  expect(nextTurn(room({ turn: 7 }))).toBeNull()
})
it('並べ替えで人が増減しない', () => expect(shuffle([1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]))
it('Firebase の設定をそのまま貼り付けて読める', () => {
  expect(parseConfig(`// comment\nconst firebaseConfig = {\n apiKey: "AIza_x",\n  authDomain: "p.firebaseapp.com",\n projectId: "p",\n};`))
    .toEqual({ apiKey: 'AIza_x', authDomain: 'p.firebaseapp.com', projectId: 'p' })
  expect(parseConfig('{"apiKey":"k","projectId":"p"}')).toEqual({ apiKey: 'k', projectId: 'p' })
  expect(parseConfig('')).toBeNull()
})
