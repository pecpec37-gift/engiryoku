// ひとりでお試し：スマホ1台で、コンピューターの4人と遊んで流れを確かめる。
import * as A from './actions'
import { MemoryDb, MemoryServer } from './db/memory'
import type { Data, Db } from './db/types'
import { actorOf, randomInt, themeOf, type Room } from './game'

const BOTS = ['さくら', 'けんじ', 'はなこ', 'ゆうた']
export async function openDemo(): Promise<{ db: Db; code: string }> {
  const server = new MemoryServer()
  const me = new MemoryDb(server, 'me')
  const code = await A.createRoom(me, 'あなた')
  const done = new Set<string>()
  /** 同じ場面で二度動かないようにして、少し待ってから動かす */
  const once = (key: string, ms: number, fn: () => Promise<unknown>) => {
    if (done.has(key)) return
    done.add(key)
    setTimeout(() => { fn().catch(() => {}) }, ms)
  }
  BOTS.forEach((name, i) => {
    const db = new MemoryDb(server, `bot${i}`)
    setTimeout(() => { A.joinRoom(db, code, name).catch(() => {}) }, 700 * (i + 1))
    db.watch(`rooms/${code}`, (d: Data | null) => {
      const r = d as unknown as Room | null
      if (!r || r.status !== 'playing') return
      const key = `${r.gameNo}-${r.turn}-${i}-${r.phase}`
      const mine = actorOf(r) === db.uid
      if (r.phase === 'ready' && mine) once(key, 4000, async () => { await A.drawCard(db, code, r.gameNo, r.turn); await A.beginActing(db, code, r.turn) })
      if (r.phase === 'acting' && mine) once(key, Math.min(7000, r.settings.actSec * 1000), () => A.openVoting(db, code, r.turn))
      if (r.phase === 'voting' && !mine) once(key, 1500 + randomInt(5000), () => A.vote(db, code, r, randomInt(themeOf(r).options.length)))
    }, () => {})
  })
  return { db: me, code }
}
