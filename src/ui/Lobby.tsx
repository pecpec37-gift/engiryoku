import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import * as A from '../actions'
import type { Settings } from '../game'
import { sounds } from '../sound'
import { Button, Confirm, Stage } from './parts'
import type { Ctx } from './RoomView'

/** LINEの中で開かれても、いつものブラウザで開き直す目印（openExternalBrowser）をつける */
const inviteUrl = (code: string) => `${location.origin}${location.pathname}?room=${code}&openExternalBrowser=1`

export function Lobby({ db, code, room, me, isHost, busy, run, away, demo, setup }: Ctx & { setup: () => void }) {
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState(false)
  const url = inviteUrl(code)
  useEffect(() => { void QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' }).then(setQr) }, [url])
  const n = room.active.length
  const s = room.settings
  return <Stage title="参加者を待っています" sub="待機画面">
    {demo ? <p className="note">本番ではここに、参加用のQRコードと6桁のルームコードが出ます。</p> : <section className="invite">
      <div className="qr" role="img" aria-label="参加用のQRコード" dangerouslySetInnerHTML={{ __html: qr }} />
      <p>カメラで写すか、このコードを入力</p>
      <strong aria-label={`ルームコード ${code}`}>{code.slice(0, 3)} {code.slice(3)}</strong>
      <Button onClick={() => navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500) }, () => {})}>
        {copied ? 'コピーしました' : '参加用リンクをコピー'}</Button>
    </section>}
    <section><h2>参加者 {n}名<small>（最大{s.maxPlayers}名）</small></h2>
      <ul className="people">{room.active.map((u) => <li key={u}><span>{room.members[u]}</span>
        {u === room.hostId && <em>ホスト</em>}{u === me && <em>あなた</em>}{isHost && away(u) && <em className="bad">通信切れ</em>}</li>)}</ul></section>
    <section><h2>ゲームの設定</h2>
      <p>お題{s.themes}問・演技{s.actSec}秒・回答{s.voteSec}秒・正解{s.point}点・演技者{s.actorMult}倍・効果音{s.sound ? 'あり' : 'なし'}・身振り手振り{s.gesture ? 'あり' : 'なし'}</p>
      <p className="hint">全部で{n * s.themes}回の演技（およそ{Math.max(1, Math.round(n * s.themes * (s.actSec + s.voteSec + 30) / 60))}分）</p></section>
    {isHost ? <>
      <Button onClick={setup}>ゲーム設定</Button>
      {n < 3 ? <Button main disabled>あと{3 - n}名でゲーム開始</Button>
        : <Confirm main disabled={busy} label="ゲーム開始" ask={`${n}名で始めますか？始めたあとは、新しい人は参加できません。`} yes={`${n}名で始める`}
            onYes={() => run(async () => { await A.startGame(db, code); if (s.sound) sounds.start() })} />}
    </> : <p className="wait" role="status">ホストの{room.members[room.hostId]}さんが始めるまで、お待ちください。</p>}
  </Stage>
}

const Step = ({ id, label, unit, v, min, max, by = 1, set }:
  { id: string; label: string; unit: string; v: number; min: number; max: number; by?: number; set: (v: number) => void }) =>
  <div className="step" role="group" aria-labelledby={id}><span id={id}>{label}</span><div>
    <button type="button" aria-label={`${label}を減らす`} disabled={v <= min} onClick={() => set(Math.max(min, v - by))}>－</button>
    <output>{v}<small>{unit}</small></output>
    <button type="button" aria-label={`${label}を増やす`} disabled={v >= max} onClick={() => set(Math.min(max, v + by))}>＋</button></div></div>
function Pick<T>({ label, v, items, set }: { label: string; v: T; items: [T, string][]; set: (v: T) => void }) {
  return <div className="step" role="group" aria-label={label}><span>{label}</span><div className="pick">{items.map(([x, t]) =>
    <button type="button" key={t} aria-pressed={x === v} onClick={() => set(x)}>{x === v && '✓ '}{t}</button>)}</div></div>
}
export function SettingsPage({ db, code, room, busy, run, back }: Ctx & { back: () => void }) {
  const [s, setS] = useState<Settings>(room.settings)
  const up = (p: Partial<Settings>) => setS((o) => ({ ...o, ...p }))
  const n = room.active.length
  const save = async () => { await A.saveSettings(db, code, s) }
  return <Stage title="ゲーム設定">
    <Step id="s1" label="参加人数の上限" unit="名" v={s.maxPlayers} min={Math.max(3, n)} max={10} set={(maxPlayers) => up({ maxPlayers })} />
    <Step id="s2" label="お題の数" unit="問" v={s.themes} min={1} max={10} set={(themes) => up({ themes })} />
    <Step id="s3" label="演技時間" unit="秒" v={s.actSec} min={10} max={60} by={5} set={(actSec) => up({ actSec })} />
    <Step id="s4" label="回答時間" unit="秒" v={s.voteSec} min={10} max={60} by={5} set={(voteSec) => up({ voteSec })} />
    <Step id="s5" label="正解した人の得点" unit="点" v={s.point} min={1} max={3} set={(point) => up({ point })} />
    <Pick label="演技者の得点（正解者1人につき）" v={s.actorMult} items={[[1, '1点（1倍）'], [2, '2点（2倍）']]} set={(actorMult) => up({ actorMult })} />
    <Pick label="効果音" v={s.sound} items={[[true, 'あり'], [false, 'なし']]} set={(sound) => up({ sound })} />
    <Pick label="身振り手振り" v={s.gesture} items={[[true, '使ってよい'], [false, '使わない']]} set={(gesture) => up({ gesture })} />
    <Button main={n < 3} disabled={busy} onClick={() => run(async () => { await save(); back() })}>保存して待機画面へ</Button>
    {n >= 3 && <Confirm main disabled={busy} label="ゲーム開始" ask={`この設定で、${n}名で始めますか？`} yes={`${n}名で始める`}
      onYes={() => run(async () => { await save(); await A.startGame(db, code); if (s.sound) sounds.start() })} />}
  </Stage>
}
