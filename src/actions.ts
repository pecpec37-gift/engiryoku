// ルームに対する操作。どれも firestore.rules の許可と1対1で対応している。
import { Append, NOW, type Data, type Db } from './db/types'
import { DEFAULT_SETTINGS, allVoted, newRoomCode, nextTurn, pickThemes, shuffle } from './game'
import type { Phase, Room, Settings, TurnRecord } from './game'

/** 画面にそのまま出せる日本語のエラー */
export class GameError extends Error {}
const roomPath = (code: string) => `rooms/${code}`
export const turnPath = (code: string, g: number, t: number) => `rooms/${code}/games/${g}/turns/${t}`
export const presencePath = (code: string) => `rooms/${code}/presence`

const onRoom = (db: Db, code: string, fn: (r: Room) => Partial<Record<keyof Room, unknown>> | null) =>
  db.tx(roomPath(code), (d) => {
    if (!d) throw new GameError('このルームは見つかりませんでした。')
    return fn(d as unknown as Room) as Data | null
  })

export function cleanName(name: string) {
  const n = name.trim()
  if (!n) throw new GameError('ニックネームを入力してください。')
  if ([...n].length > 10 || n.length > 10) throw new GameError('ニックネームは10文字までです。')
  return n
}

export async function createRoom(db: Db, rawName: string): Promise<string> {
  const name = cleanName(rawName)
  for (let i = 0; i < 5; i++) {
    const code = newRoomCode()
    let taken = false
    await db.tx(roomPath(code), (d) => {
      taken = !!d
      return d ? null : {
        hostId: db.uid, createdAt: NOW, status: 'lobby', members: { [db.uid]: name }, active: [db.uid],
        settings: DEFAULT_SETTINGS, gameNo: 0, order: [], themeIds: [], used: [],
        turn: 0, phase: 'ready', phaseAt: NOW, voted: [],
      }
    }, 'set')
    if (!taken) { await beat(db, code); return code }
  }
  throw new GameError('ルームを作れませんでした。もう一度お試しください。')
}

export async function joinRoom(db: Db, code: string, rawName: string) {
  const name = cleanName(rawName)
  if (!/^\d{6}$/.test(code)) throw new GameError('ルームコードは6桁の数字です。')
  await onRoom(db, code, (r) => {
    if (r.members[db.uid]) return r.active.includes(db.uid) ? null : { active: [...r.active, db.uid] }
    if (r.status !== 'lobby') throw new GameError('いまゲーム中です。終わってから、もう一度参加してください。')
    if (r.active.length >= r.settings.maxPlayers) throw new GameError(`定員（${r.settings.maxPlayers}名）に達しています。`)
    if (Object.values(r.members).includes(name)) throw new GameError('同じ名前の人がいます。別の名前にしてください。')
    return { members: { ...r.members, [db.uid]: name }, active: [...r.active, db.uid] }
  })
}

/** 退室する（who を指定すると、ホストがその人を退出扱いにする） */
export const removeMember = (db: Db, code: string, who = db.uid) =>
  onRoom(db, code, (r) => {
    if (!r.active.includes(who)) return null
    const active = r.active.filter((u) => u !== who)
    const patch: Partial<Room> = { active }
    if (r.status === 'lobby') patch.members = Object.fromEntries(Object.entries(r.members).filter(([u]) => u !== who))
    if (r.hostId === who && active.length) patch.hostId = active[0]
    return patch
  })
export const takeOverHost = (db: Db, code: string) =>
  onRoom(db, code, (r) => (r.hostId === db.uid ? null : { hostId: db.uid }))
export const saveSettings = (db: Db, code: string, settings: Settings) =>
  onRoom(db, code, (r) => {
    if (settings.maxPlayers < r.active.length) throw new GameError(`もう${r.active.length}名が参加しています。`)
    return { settings }
  })

export const startGame = (db: Db, code: string) =>
  onRoom(db, code, (r) => {
    if (r.status !== 'lobby') return null
    if (r.active.length < 3) throw new GameError('3名以上集まると始められます。')
    const themeIds = pickThemes(r.settings.themes, r.used)
    return {
      status: 'playing', gameNo: r.gameNo + 1, order: shuffle(r.active), themeIds,
      used: [...new Set([...r.used, ...themeIds])], turn: 0, phase: 'ready', phaseAt: NOW, voted: [],
    }
  })

/** 自分のカードを引く。もう引いていれば同じカードを返す */
export async function drawCard(db: Db, code: string, g: number, t: number): Promise<number> {
  const path = turnPath(code, g, t)
  await db.tx(path, (d) => (d ? null : { uid: db.uid, at: NOW }), 'set')
  return (await db.get(path))!.at as number
}

const go = (db: Db, code: string, turn: number, from: Phase, to: Phase, ok: (r: Room) => boolean = () => true) =>
  onRoom(db, code, (r) =>
    r.status === 'playing' && r.turn === turn && r.phase === from && ok(r) ? { phase: to, phaseAt: NOW } : null)
export const beginActing = (db: Db, code: string, turn: number) => go(db, code, turn, 'ready', 'acting')
export const openVoting = (db: Db, code: string, turn: number) => go(db, code, turn, 'acting', 'voting')
export const reveal = (db: Db, code: string, turn: number) => go(db, code, turn, 'voting', 'result')
export const revealIfAllVoted = (db: Db, code: string, turn: number) => go(db, code, turn, 'voting', 'result', allVoted)

export const vote = (db: Db, code: string, r: Room, choice: number) =>
  db.batch([
    { kind: 'set', path: `${turnPath(code, r.gameNo, r.turn)}/votes/${db.uid}`, data: { choice, at: NOW } },
    { kind: 'update', path: roomPath(code), data: { voted: new Append(db.uid) } },
  ])

/** 次の演技へ（残っていなければ最終結果へ）。演技前の人をとばすときにも使う */
export const goNext = (db: Db, code: string, turn: number) =>
  onRoom(db, code, (r) => {
    if (r.status !== 'playing' || r.turn !== turn || !['ready', 'result'].includes(r.phase)) return null
    const t = nextTurn(r)
    return t === null ? { status: 'final' } : { turn: t, phase: 'ready', phaseAt: NOW, voted: [] }
  })
export const finishGame = (db: Db, code: string) =>
  onRoom(db, code, (r) => (r.status === 'playing' ? { status: 'final' } : null))
export const playAgain = (db: Db, code: string) =>
  onRoom(db, code, (r) => r.status !== 'final' ? null : {
    status: 'lobby', members: Object.fromEntries(r.active.map((u) => [u, r.members[u]])),
  })

export const beat = (db: Db, code: string) =>
  db.batch([{ kind: 'set', path: `${presencePath(code)}/${db.uid}`, data: { at: NOW } }])

/** 発表が済んだ演技の記録を読む */
export async function fetchTurn(db: Db, code: string, g: number, t: number): Promise<TurnRecord> {
  const path = turnPath(code, g, t)
  const [card, votes] = await Promise.all([db.get(path), db.list(`${path}/votes`)])
  return {
    cardAt: (card?.at as number) ?? null,
    votes: Object.fromEntries(Object.entries(votes).map(([u, v]) => [u, v.choice as number])),
  }
}
