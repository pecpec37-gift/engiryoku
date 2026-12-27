import { useCallback, useEffect, useRef, useState } from 'react'
import * as A from './actions'
import type { Db } from './db/types'
import { actorOf, allVoted, revealedTurns, type Room, type TurnRecord } from './game'

/** ルームの状態を見張る。undefined=読み込み中、null=ルームがない */
export function useRoom(db: Db | null, code: string | null) {
  const [room, setRoom] = useState<Room | null | undefined>(undefined)
  const [online, setOnline] = useState(true)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    setRoom(undefined)
    if (!db || !code) return
    return db.watch(`rooms/${code}`, (d, on) => { setRoom(d as unknown as Room | null); setOnline(on) },
      () => { setOnline(false); setTimeout(() => setRetry((n) => n + 1), 3000) })
  }, [db, code, retry])
  // 一瞬の途切れではお知らせを出さない
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    if (online) { setOffline(false); return }
    const t = setTimeout(() => setOffline(true), 2500)
    return () => clearTimeout(t)
  }, [online])
  return { room, offline }
}

const BEAT = 25000
/** 接続確認を送り、サーバーとの時計のずれを測る。ホストは全員、ほかの人はホストの接続を見る */
export function usePresence(db: Db, code: string, joined: boolean, hostId: string) {
  const [offset, setOffset] = useState(0)
  const [seen, setSeen] = useState<Record<string, number>>({})
  useEffect(() => {
    if (!joined) return
    let alive = true
    let best = Infinity
    const run = async () => {
      if (document.visibilityState === 'hidden') return
      try {
        const t0 = Date.now()
        await A.beat(db, code)
        const t1 = Date.now()
        // いちばん通信が速かったときの値を採用する
        if (t1 - t0 >= best) return
        const d = await db.get(`${A.presencePath(code)}/${db.uid}`)
        if (alive && d) { best = t1 - t0; setOffset((d.at as number) - (t0 + t1) / 2) }
      } catch { /* 次の回でやり直す */ }
    }
    void run()
    const second = setTimeout(run, 3000)
    const id = setInterval(run, BEAT)
    document.addEventListener('visibilitychange', run)
    return () => { alive = false; clearInterval(id); clearTimeout(second); document.removeEventListener('visibilitychange', run) }
  }, [db, code, joined])
  const isHost = hostId === db.uid
  useEffect(() => {
    if (!joined) return
    setSeen({})
    return isHost
      ? db.watchList(A.presencePath(code), (l) => setSeen(Object.fromEntries(Object.entries(l).map(([u, d]) => [u, d.at as number]))), () => {})
      : db.watch(`${A.presencePath(code)}/${hostId}`, (d) => setSeen(d ? { [hostId]: d.at as number } : {}), () => {})
  }, [db, code, joined, isHost, hostId])
  return { offset, seen }
}

/** 0.25秒ごとに更新される、サーバーに合わせた現在時刻 */
export function useNow(offset: number) {
  const [now, setNow] = useState(() => Date.now() + offset)
  useEffect(() => {
    const f = () => setNow(Date.now() + offset)
    f()
    const id = setInterval(f, 250)
    return () => clearInterval(id)
  }, [offset])
  return now
}

export const phaseLimit = (r: Room) => (r.phase === 'acting' ? r.settings.actSec : r.phase === 'voting' ? r.settings.voteSec : 0) * 1000

/** 時間切れ・全員回答・演技者の退室を見つけて、自動で次へ進める。ホストの端末が先に、だめならほかの端末が進める */
export function useAutoAdvance(db: Db, code: string, room: Room, offset: number) {
  const latest = useRef({ room, offset })
  latest.current = { room, offset }
  useEffect(() => {
    let since = 0
    let key = ''
    let busy = false
    const wait = room.hostId === db.uid ? 0 : 1200 + Math.random() * 2500
    const id = setInterval(async () => {
      const { room: r, offset: o } = latest.current
      if (busy || r.status !== 'playing' || !r.active.includes(db.uid)) return
      const over = Date.now() + o - r.phaseAt - phaseLimit(r) > 200
      const step =
        r.phase === 'ready' && !r.active.includes(actorOf(r)) ? A.goNext
        : r.phase === 'acting' && over ? A.openVoting
        : r.phase === 'voting' && allVoted(r) ? A.revealIfAllVoted
        : r.phase === 'voting' && over ? A.reveal : null
      if (!step) { key = ''; return }
      const k = `${r.gameNo}-${r.turn}-${r.phase}`
      if (k !== key) { key = k; since = Date.now() }
      if (Date.now() - since < wait) return
      busy = true
      // ほかの端末が先に進めた場合は失敗するが、それで問題ない
      try { await step(db, code, r.turn) } catch { await new Promise((f) => setTimeout(f, 700)) }
      busy = false
    }, 250)
    return () => clearInterval(id)
  }, [db, code, room.hostId])
}

/** 発表済みの演技の記録を集める。画面を開き直しても、最初から集め直して復元する */
export function useRecords(db: Db, code: string, room: Room) {
  const [records, setRecords] = useState<Record<number, TurnRecord>>({})
  const g = room.gameNo
  const need = revealedTurns(room).length
  useEffect(() => { setRecords({}) }, [code, g])
  useEffect(() => {
    let alive = true
    let timer = 0
    const load = async () => {
      const miss = Array.from({ length: need }, (_, i) => i).filter((t) => !records[t])
      if (!miss.length) return
      try {
        const got = await Promise.all(miss.map(async (t) => [t, await A.fetchTurn(db, code, g, t)] as const))
        if (alive) setRecords((r) => ({ ...r, ...Object.fromEntries(got) }))
      } catch { if (alive) timer = window.setTimeout(load, 1500) }
    }
    void load()
    return () => { alive = false; clearTimeout(timer) }
  }, [db, code, g, need])
  return { records, ready: Array.from({ length: need }, (_, i) => i).every((t) => records[t]) }
}

/** ボタンの処理。二度押しを防ぎ、失敗したら日本語で知らせる */
export function useAction(notify: (m: string) => void) {
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const run = useCallback(async (fn: () => Promise<unknown>) => {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try { await fn() } catch (e) {
      const c = (e as { code?: string; message?: string }).code ?? (e as Error).message
      notify(e instanceof A.GameError ? e.message
        : c === 'resource-exhausted' ? '今日の無料枠を使い切りました。日本時間の夕方ごろに回復します。'
        : c === 'permission-denied' ? '操作が間に合わなかったか、許可されていません。画面を確かめてもう一度お試しください。'
        : '通信がうまくいきませんでした。もう一度お試しください。')
    } finally { lock.current = false; setBusy(false) }
  }, [notify])
  return { busy, run }
}

/** 遊んでいる間、画面が暗くならないようにする */
export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    const get = () => {
      if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => { lock = l }, () => {})
    }
    get()
    document.addEventListener('visibilitychange', get)
    return () => { document.removeEventListener('visibilitychange', get); void lock?.release() }
  }, [])
}
