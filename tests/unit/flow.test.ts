// 通し試験。普段は簡易エンジン＋本物の firestore.rules で動かし、
// FIRESTORE_EMULATOR_HOST があるときは Firebase 公式エミュレーターで同じ試験を行う。
import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'
import { FirebaseDb } from '../../src/db/firebase'
import { MemoryDb, MemoryServer } from '../../src/db/memory'
import { NOW, type Data, type Db } from '../../src/db/types'
import * as A from '../../src/actions'
import { actorOf, cardIndex, themeOf, totalTurns, type Room } from '../../src/game'
import { RulesEngine } from '../sim/rules'

const emu = process.env.FIRESTORE_EMULATOR_HOST
const engine = new RulesEngine(readFileSync('firestore.rules', 'utf8'))
const apps: FirebaseApp[] = []
let seq = 0
function world() {
  const server = new MemoryServer(engine)
  const run = `r${Date.now()}${seq++}`
  return {
    server,
    as(name: string): Db {
      const uid = run + name
      if (!emu) return new MemoryDb(server, uid)
      const app = initializeApp({ projectId: 'demo-engiryoku', apiKey: 'x' }, uid)
      apps.push(app)
      const fs = getFirestore(app)
      const [h, p] = emu.split(':')
      connectFirestoreEmulator(fs, h, Number(p), { mockUserToken: { sub: uid } })
      return new FirebaseDb(fs, uid)
    },
    async wait(ms: number) { if (emu) await new Promise((r) => setTimeout(r, ms)); else server.skew += ms },
  }
}
afterAll(async () => { await Promise.all(apps.map((a) => deleteApp(a))) })

const denied = async (p: Promise<unknown>) => expect(await p.then(() => '許可された', (e) => String(e.code ?? e.message))).toBe('permission-denied')
async function party(n: number) {
  const w = world()
  const db = Array.from({ length: n }, (_, i) => w.as('p' + i))
  const code = await A.createRoom(db[0], '参加者0')
  for (let i = 1; i < n; i++) await A.joinRoom(db[i], code, '参加者' + i)
  const by = Object.fromEntries(db.map((d) => [d.uid, d]))
  return { w, db, code, by, room: async () => (await db[0].get(`rooms/${code}`)) as unknown as Room }
}
type Party = Awaited<ReturnType<typeof party>>
const set = (p: Party, s: object) => p.room().then((r) => A.saveSettings(p.db[0], p.code, { ...r.settings, ...s }))
async function toVoting(p: Party) {
  let r = await p.room()
  const actor = p.by[actorOf(r)]
  const at = await A.drawCard(actor, p.code, r.gameNo, r.turn)
  await A.beginActing(actor, p.code, r.turn)
  await A.openVoting(actor, p.code, r.turn)
  r = await p.room()
  return { r, actor, card: cardIndex(at, themeOf(r).options.length), voters: r.active.filter((u) => u !== actor.uid).map((u) => p.by[u]) }
}

describe.each([3, 10])('%i名で最後まで遊ぶ', (n) => {
  it('全員が1回ずつ演技し、得点の合計が合う', async () => {
    const p = await party(n)
    await set(p, { themes: 2 })
    await A.startGame(p.db[0], p.code)
    const acted: string[] = []
    const expected: Record<string, number> = {}
    let r = await p.room()
    const total = totalTurns(r)
    expect(total).toBe(n * 2)
    for (let t = 0; t < total; t++) {
      const s = await toVoting(p)
      expect(s.r.turn).toBe(t)
      acted.push(s.actor.uid)
      // 奇数番目の人だけ正解する。全員ほぼ同時に送る
      await Promise.all(s.voters.map((v, i) => A.vote(v, p.code, s.r, i % 2 ? s.card : (s.card + 1) % 4 === s.card ? 0 : (s.card + 1) % 6)))
      const right = s.voters.filter((_, i) => i % 2)
      for (const v of right) expected[v.uid] = (expected[v.uid] ?? 0) + 1
      expected[s.actor.uid] = (expected[s.actor.uid] ?? 0) + right.length
      await A.revealIfAllVoted(s.voters[0], p.code, t)
      expect((await p.room()).phase).toBe('result')
      await A.goNext(p.db[0], p.code, t)
    }
    r = await p.room()
    expect(r.status).toBe('final')
    for (const u of r.order) expect(acted.filter((x) => x === u).length).toBe(2)
    const { ranking } = await import('../../src/game')
    // 全員の端末で、同じ順位が計算される
    for (const d of [p.db[0], p.db[n - 1]]) {
      const recs = Object.fromEntries(await Promise.all(Array.from({ length: total }, async (_, t) => [t, await A.fetchTurn(d, p.code, r.gameNo, t)] as const)))
      for (const x of ranking(r, recs)) expect(x.score).toBe(expected[x.uid] ?? 0)
    }
    await A.playAgain(p.db[0], p.code)
    await A.startGame(p.db[0], p.code)
    r = await p.room()
    expect([r.status, r.gameNo, r.turn, r.used.length]).toEqual(['playing', 2, 0, 4])
  }, 60000)
})

describe('秘密と不正防止', () => {
  it('カードと回答は、発表まで本人しか読めない', async () => {
    const p = await party(3)
    await A.startGame(p.db[0], p.code)
    const s = await toVoting(p)
    const path = A.turnPath(p.code, 1, 0)
    for (const v of s.voters) await denied(v.get(path))
    await denied(p.w.as('よその人').get(path))
    await A.vote(s.voters[0], p.code, s.r, 1)
    await denied(s.voters[1].get(`${path}/votes/${s.voters[0].uid}`))
    await denied(s.actor.list(`${path}/votes`))
    expect((await s.voters[0].get(`${path}/votes/${s.voters[0].uid}`))!.choice).toBe(1)
    await A.vote(s.voters[1], p.code, s.r, 2)
    await A.reveal(s.voters[1], p.code, 0)
    for (const v of s.voters) expect(await v.get(path)).not.toBeNull()
    await denied(p.w.as('よその人2').list(`${path}/votes`))
  })
  it('カードは引き直せず、自分で選べず、ほかの人は引けない', async () => {
    const p = await party(3)
    await A.startGame(p.db[0], p.code)
    const r = await p.room()
    const actor = p.by[actorOf(r)]
    const other = p.db.find((d) => d !== actor)!
    const path = A.turnPath(p.code, 1, 0)
    await denied(actor.batch([{ kind: 'set', path, data: { uid: actor.uid, at: 6000 } }]))
    await denied(other.batch([{ kind: 'set', path, data: { uid: other.uid, at: NOW } }]))
    await denied(actor.batch([{ kind: 'set', path: A.turnPath(p.code, 1, 1), data: { uid: actor.uid, at: NOW } }]))
    await denied(A.beginActing(actor, p.code, 0)) // カードを見る前には始められない
    const at = await A.drawCard(actor, p.code, 1, 0)
    await p.w.wait(5)
    expect(await A.drawCard(actor, p.code, 1, 0)).toBe(at)
    await denied(actor.batch([{ kind: 'set', path, data: { uid: actor.uid, at: NOW } }]))
    await denied(A.beginActing(other, p.code, 0))
  })
  it('演技者は回答できず、回答は1人1回で変更できない', async () => {
    const p = await party(4)
    await A.startGame(p.db[0], p.code)
    const s = await toVoting(p)
    await denied(A.vote(s.actor, p.code, s.r, 0))
    await A.vote(s.voters[0], p.code, s.r, 0)
    await denied(A.vote(s.voters[0], p.code, s.r, 1))
    const votes = `${A.turnPath(p.code, 1, 0)}/votes`
    await denied(s.voters[1].batch([{ kind: 'set', path: `${votes}/${s.voters[1].uid}`, data: { choice: 0, at: NOW } }]))
    await denied(s.voters[1].batch([{ kind: 'update', path: `rooms/${p.code}`, data: { voted: [s.voters[0].uid, s.voters[1].uid] } }]))
    await denied(A.vote(s.voters[1], p.code, s.r, 9))
    await denied(A.reveal(p.db[0], p.code, 0)) // 全員そろわず時間も残っていれば、ホストでも発表できない
  })
  it('ルームの中身を直接書きかえられない', async () => {
    const p = await party(3)
    await A.startGame(p.db[0], p.code)
    const w = (d: Db, data: Data) => denied(d.batch([{ kind: 'update', path: `rooms/${p.code}`, data }]))
    const r = await p.room()
    for (const d of [p.db[0], p.db[1]]) {
      await w(d, { phase: 'result', phaseAt: NOW })
      await w(d, { settings: { ...r.settings, point: 3 } })
      await w(d, { order: [...r.order].reverse() })
      await w(d, { gameNo: 5 })
      await w(d, { themeIds: [...r.themeIds].reverse() })
    }
    await w(p.db[1], { hostId: p.db[1].uid })
    await w(p.db[1], { active: [p.db[1].uid, p.db[2].uid] })
    await w(p.db[1], { status: 'final' })
    await w(p.db[1], { turn: 1, phase: 'ready', phaseAt: NOW, voted: [] })
    await w(p.w.as('よその人'), { active: [] })
  })
})

describe('入室', () => {
  it('11人目・ゲーム中・同じ名前・3名未満の開始をことわる', async () => {
    const p = await party(10)
    const x = p.w.as('x')
    await expect(A.joinRoom(x, p.code, '十一人目')).rejects.toThrow('定員')
    const r = await p.room()
    await denied(x.batch([{ kind: 'update', path: `rooms/${p.code}`, data: { members: { ...r.members, [x.uid]: 'x' }, active: [...r.active, x.uid] } }]))
    const q = await party(2)
    await expect(A.startGame(q.db[0], q.code)).rejects.toThrow('3名以上')
    await denied(q.db[1].batch([{ kind: 'update', path: `rooms/${q.code}`, data: { settings: { ...r.settings, themes: 5 } } }]))
    await expect(A.joinRoom(q.w.as('y'), q.code, '参加者1')).rejects.toThrow('同じ名前')
    await A.joinRoom(q.w.as('y'), q.code, '三人目')
    await A.startGame(q.db[0], q.code)
    await expect(A.joinRoom(q.w.as('z'), q.code, '四人目')).rejects.toThrow('ゲーム中')
  })
  it.each([1, 2, 3])('同時に入室しても全員が入れる（%i回目）', async () => {
    const w = world()
    const host = w.as('h')
    const code = await A.createRoom(host, 'ホスト')
    await Promise.all(Array.from({ length: 9 }, (_, i) => A.joinRoom(w.as('g' + i), code, '客' + i)))
    expect(((await host.get(`rooms/${code}`)) as unknown as Room).active.length).toBe(10)
  }, 30000)
})

describe('途中退出・通信切断', () => {
  it('演技者が抜けたら、だれの端末からでも次へ進める', async () => {
    const p = await party(4)
    await A.startGame(p.db[0], p.code)
    // ホスト以外が演技者になるまで進める
    let r = await p.room()
    while (actorOf(r) === p.db[0].uid) { await A.goNext(p.db[0], p.code, r.turn); r = await p.room() }
    const actor = p.by[actorOf(r)]
    const other = p.db.find((d) => d !== actor && d !== p.db[0])!
    await denied(A.goNext(other, p.code, r.turn))
    await A.removeMember(actor, p.code)
    await A.goNext(other, p.code, r.turn)
    const r2 = await p.room()
    expect(r2.turn).toBeGreaterThan(r.turn)
    expect(actorOf(r2)).not.toBe(actor.uid)
    await A.joinRoom(actor, p.code, 'なんでもよい') // 戻ってこられる
    expect((await p.room()).active).toContain(actor.uid)
  })
  it('回答者が抜けても、残りの全員がそろえば発表できる', async () => {
    const p = await party(4)
    await A.startGame(p.db[0], p.code)
    const s = await toVoting(p)
    const gone = s.voters.find((v) => v !== p.db[0])!
    await A.removeMember(p.db[0], p.code, gone.uid) // ホストが退出扱いにする
    const rest = s.voters.filter((v) => v !== gone)
    for (const v of rest) await A.vote(v, p.code, s.r, 0)
    await A.revealIfAllVoted(rest[0], p.code, 0)
    expect((await p.room()).phase).toBe('result')
  })
  it('ホストが退室したら、次の人がホストになる（待機中もゲーム中も）', async () => {
    const p = await party(5)
    await A.removeMember(p.db[0], p.code)
    let r = (await p.db[1].get(`rooms/${p.code}`)) as unknown as Room
    expect([r.hostId, Object.keys(r.members).length]).toEqual([p.db[1].uid, 4])
    await A.startGame(p.db[1], p.code)
    await A.removeMember(p.db[1], p.code)
    r = (await p.db[2].get(`rooms/${p.code}`)) as unknown as Room
    expect([r.hostId, r.active.length, Object.keys(r.members).length]).toEqual([p.db[2].uid, 3, 4])
  })
  it.skipIf(!!emu)('ホストの通信が60秒とだえたら引き継げる。元気なうちは引き継げない', async () => {
    const p = await party(3)
    await A.beat(p.db[0], p.code)
    await p.w.wait(50000)
    await denied(A.takeOverHost(p.db[1], p.code))
    await p.w.wait(11000)
    await A.takeOverHost(p.db[1], p.code)
    expect((await p.room()).hostId).toBe(p.db[1].uid)
  })
  it('時間切れなら、だれの端末からでも進み、遅れた回答は受け付けない', async () => {
    const p = await party(3)
    await set(p, { actSec: 10, voteSec: 10 })
    await A.startGame(p.db[0], p.code)
    const r = await p.room()
    const actor = p.by[actorOf(r)]
    const g = p.db.find((d) => d !== actor && d !== p.db[0])!
    await A.drawCard(actor, p.code, 1, 0)
    await A.beginActing(actor, p.code, 0)
    await denied(A.openVoting(g, p.code, 0))
    await p.w.wait(10100)
    await A.openVoting(g, p.code, 0)
    await denied(A.reveal(g, p.code, 0))
    await p.w.wait(12500)
    await denied(A.vote(g, p.code, await p.room(), 0))
    await A.reveal(g, p.code, 0)
    expect((await p.room()).phase).toBe('result')
  }, 40000)
  it('最後の番をとばすと最終結果になり、途中終了もできる', async () => {
    const p = await party(3)
    await set(p, { themes: 1 })
    await A.startGame(p.db[0], p.code)
    for (let t = 0; t < 3; t++) await A.goNext(p.db[0], p.code, t)
    expect((await p.room()).status).toBe('final')
    await A.playAgain(p.db[0], p.code)
    await A.startGame(p.db[0], p.code)
    await A.finishGame(p.db[0], p.code)
    expect((await p.room()).status).toBe('final')
  })
})
it.skipIf(!!emu)('ルールの式の数が、本番の上限（1000）に十分おさまる', () => {
  console.log('最大の式の数', engine.maxSteps)
  expect(engine.maxSteps).toBeLessThan(700)
})
