import { useCallback, useEffect, useState } from 'react'
import * as A from './actions'
import type { Db } from './db/types'
import { openFirebase, parseConfig } from './db/firebase'
import { openDemo } from './demo'
import { useAction, useRoom, useWakeLock } from './hooks'
import { sounds, unlockSound } from './sound'
import { Back, Button, Stage, Toast } from './ui/parts'
import { HowTo, NameForm, Top } from './ui/Entry'
import { RoomView } from './ui/RoomView'

const config = parseConfig(import.meta.env.VITE_FIREBASE_CONFIG)
const KEY = 'engiryoku-room'
const saved = {
  get: () => { try { return localStorage.getItem(KEY) } catch { return null } },
  set: (c: string | null) => { try { if (c) localStorage.setItem(KEY, c); else localStorage.removeItem(KEY) } catch { /* 保存できなくても遊べる */ } },
}
const invited = /^\d{6}$/.exec(new URLSearchParams(location.search).get('room') ?? '')?.[0] ?? null
const clearUrl = () => { try { history.replaceState(null, '', location.pathname) } catch { /* 埋め込み表示では変えられない */ } }

type Page = 'top' | 'create' | 'join' | 'howto'
export function App() {
  const [db, setDb] = useState<Db | null>(null)
  const [openError, setOpenError] = useState(false)
  const [tries, setTries] = useState(0)
  const [page, setPage] = useState<Page>(invited ? 'join' : 'top')
  const [code, setCode] = useState<string | null>(config ? invited ?? saved.get() : null)
  const [demo, setDemo] = useState(false)
  const [toast, setToast] = useState('')
  const notify = useCallback((m: string) => setToast(m), [])
  const { busy, run } = useAction(notify)
  const { room, offline } = useRoom(db, code)
  useWakeLock()

  useEffect(() => {
    const f = () => unlockSound()
    addEventListener('pointerdown', f)
    return () => removeEventListener('pointerdown', f)
  }, [])
  useEffect(() => {
    if (!config || demo) return
    let alive = true
    setOpenError(false)
    const open = import.meta.env.MODE === 'e2e'
      ? import('../tests/sim/remote').then((m) => m.openRemote())
      : openFirebase(config)
    open.then((d) => { if (alive) setDb(d) }, () => { if (alive) setOpenError(true) })
    return () => { alive = false }
  }, [tries, demo])

  const enter = (c: string) => { saved.set(c); clearUrl(); setCode(c) }
  const exit = () => {
    if (demo) { setDemo(false); setDb(null) } else saved.set(null)
    clearUrl()
    setCode(null)
    setPage('top')
  }
  // 1日以上前のルームには自動で戻らない
  const isMember = !!(db && room?.members[db.uid]) && Date.now() - room!.createdAt < 86400000
  // 前回のルームがもう無い、または自分がいないときはトップへ
  useEffect(() => {
    if (code && db && room !== undefined && !isMember && !demo) {
      if (page === 'join' && invited === code) { setCode(null); return }
      saved.set(null)
      setCode(null)
      if (page === 'top') setToast(room === null ? '前のルームは見つかりませんでした。' : '前のルームからは退室しています。')
    }
  }, [code, db, room, isMember, demo, page])

  const startDemo = () => run(async () => {
    const d = await openDemo()
    setDemo(true)
    setDb(d.db)
    setCode(d.code)
    sounds.start()
  })

  let view
  if (config && openError) {
    view = <Stage title="つながりません">
      <p>インターネットにつながっているか確かめてください。</p>
      <Button main onClick={() => setTries((n) => n + 1)}>もう一度つなぐ</Button>
    </Stage>
  } else if (code && (room === undefined || !db)) {
    view = <Stage title="準備しています"><p role="status">ルームの様子を確認しています…</p>
      <Back onClick={exit}>トップに戻る</Back></Stage>
  } else if (code && db && room && isMember) {
    view = <RoomView db={db} code={code} room={room} notify={notify} exit={exit} demo={demo} />
  } else if (page === 'create' || page === 'join') {
    view = <NameForm key={page} mode={page} invited={invited} busy={busy || !db} back={() => setPage('top')}
      submit={(name, c) => run(async () => {
        if (!db) return
        if (page === 'create') enter(await A.createRoom(db, name))
        else { await A.joinRoom(db, c, name); enter(c) }
        sounds.start()
      })} />
  } else if (page === 'howto') {
    view = <HowTo back={() => setPage('top')} />
  } else {
    view = <Top ready={!!config} go={setPage} demo={startDemo} />
  }
  return <>
    {demo && <p className="ribbon">お試し中：ほかの4人はコンピューターです</p>}
    {offline && !demo && <p className="ribbon off" role="alert">通信が切れています。つなぎ直しています…</p>}
    {view}
    <Toast text={toast} close={() => setToast('')} />
  </>
}
