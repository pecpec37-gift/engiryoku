import { useEffect, useState } from 'react'
import * as A from '../actions'
import type { Db } from '../db/types'
import { type Room } from '../game'
import { useAction, useAutoAdvance, useNow, usePresence, useRecords } from '../hooks'
import { Confirm, Button, Stage } from './parts'
import { Lobby, SettingsPage } from './Lobby'
import { Final, Game } from './Game'

export type Ctx = {
  db: Db; code: string; room: Room; me: string; isHost: boolean; now: number; demo: boolean
  busy: boolean; run: (fn: () => Promise<unknown>) => void; away: (uid: string) => boolean
}
const AWAY = 65000
export function RoomView({ db, code, room, notify, exit, demo }:
  { db: Db; code: string; room: Room; notify: (m: string) => void; exit: () => void; demo: boolean }) {
  const { busy, run } = useAction(notify)
  const joined = room.active.includes(db.uid)
  const isHost = room.hostId === db.uid
  const { offset, seen } = usePresence(db, code, joined, room.hostId)
  const now = useNow(offset)
  const [setup, setSetup] = useState(false)
  const [entered] = useState(now)
  useAutoAdvance(db, code, room, offset)
  const { records, ready } = useRecords(db, code, room)
  useEffect(() => { scrollTo(0, 0) }, [room.status, room.phase, room.turn, setup])
  useEffect(() => { if (room.status !== 'lobby') setSetup(false) }, [room.status])

  // 接続確認が一度も来ていない人は、入室から少し待ってから「切れている」とみなす
  const away = (u: string) => !demo && u !== db.uid && now - Math.max(seen[u] ?? 0, seen[u] ? 0 : entered) > AWAY
  const ctx: Ctx = { db, code, room, me: db.uid, isHost, now, busy, run, away, demo }

  if (!joined) return <Stage title="退室しました">
    <p>このルームからは抜けています。続きに戻ることもできます。</p>
    <Button main disabled={busy} onClick={() => run(() => A.joinRoom(db, code, room.members[db.uid]))}>ゲームに戻る</Button>
    <Button onClick={exit}>トップに戻る</Button>
  </Stage>

  return <>
    {!isHost && away(room.hostId) && <div className="alert" role="alert">
      <p>ホストの{room.members[room.hostId]}さんの通信が切れているようです。</p>
      <Button onClick={() => run(() => A.takeOverHost(db, code))} disabled={busy}>代わりにホストになる</Button>
    </div>}
    {room.status === 'lobby' ? (setup && isHost ? <SettingsPage {...ctx} back={() => setSetup(false)} /> : <Lobby {...ctx} setup={() => setSetup(true)} />)
      : room.status === 'final' ? <Final {...ctx} records={records} ready={ready} exit={() => run(async () => { await A.removeMember(db, code); exit() })} />
      : <Game {...ctx} records={records} ready={ready} />}
    {!(room.status === 'final') && !(setup && isHost) && <Menu {...ctx} exit={exit} />}
  </>
}

/** ふだんは使わない操作を、画面のいちばん下にまとめる */
function Menu({ db, code, room, isHost, busy, run, away, exit }: Ctx & { exit: () => void }) {
  const playing = room.status === 'playing'
  const others = room.active.filter((u) => u !== db.uid)
  return <details className="menu"><summary>退室・そのほか</summary><div>
    <p className="codeline">ルームコード <b>{code}</b></p>
    {isHost && others.map((u) => <Confirm key={u} disabled={busy} danger label={`${room.members[u]}さんを退出扱いにする${away(u) ? '（通信切れ）' : ''}`}
      ask={`${room.members[u]}さんを退出扱いにしますか？${playing ? 'あとから戻ることもできます。' : ''}`} yes="退出扱いにする" onYes={() => run(() => A.removeMember(db, code, u))} />)}
    {isHost && playing && <Confirm disabled={busy} danger label="ここでゲームを終える" ask="ゲームを終えて、最終結果を表示しますか？" yes="終えて結果を見る" onYes={() => run(() => A.finishGame(db, code))} />}
    <Confirm disabled={busy} danger label="ルームから退室する" ask={isHost && others.length ? '退室しますか？ホストは次の人に交代します。' : '退室しますか？'} yes="退室する"
      onYes={() => run(async () => { await A.removeMember(db, code); exit() })} />
  </div></details>
}
