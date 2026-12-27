import { useEffect, useRef, useState } from 'react'
import * as A from '../actions'
import { LETTERS, actorOf, cardIndex, nextTurn, ranking, scoreTurn, themeOf, type TurnRecord } from '../game'
import { phaseLimit } from '../hooks'
import { sounds } from '../sound'
import { Button, Clock, Confirm, Letter, Options, RankList, Stage, Word } from './parts'
import type { Ctx } from './RoomView'

type P = Ctx & { records: Record<number, TurnRecord>; ready: boolean }

/** 場面が変わったときの効果音 */
function useCues({ room, now }: Ctx) {
  const on = room.settings.sound
  const key = `${room.gameNo}-${room.turn}-${room.phase}`
  const prev = useRef(key)
  const timed = room.phase === 'acting' || room.phase === 'voting'
  const left = timed ? Math.ceil((room.phaseAt + phaseLimit(room) - now) / 1000) : 99
  const rung = useRef('')
  const lastLeft = useRef(99)
  useEffect(() => {
    if (prev.current === key) return
    // 演技が時間切れで終わったとき、自分の時計より先に切り替わっても必ず鳴らす
    const was = prev.current
    prev.current = key
    if (!on) return
    if (room.phase === 'acting') sounds.start()
    if (room.phase === 'voting' && lastLeft.current <= 1 && rung.current !== was) sounds.timeUp()
    if (room.phase === 'result') sounds.result()
  }, [key, on, room.phase])
  useEffect(() => {
    lastLeft.current = left
    if (!on || !timed) return
    if (left <= 0 && rung.current !== key) { rung.current = key; sounds.timeUp() }
    else if (left > 0 && left <= 3) sounds.tick()
  }, [left, on, key, timed])
}

export function Game(p: P) {
  const { room, me, now } = p
  useCues(p)
  const n = room.order.length
  const actor = actorOf(room)
  const sub = <>第{Math.floor(room.turn / n) + 1}問（全{room.themeIds.length}問）・{(room.turn % n) + 1}人目 / {n}人</>
  const left = room.phaseAt + phaseLimit(room) - now
  const q = { ...p, actor, sub, left, name: room.members[actor], mine: actor === me }
  const key = `${room.gameNo}-${room.turn}`
  return room.phase === 'ready' ? <Ready key={key} {...q} /> : room.phase === 'acting' ? <Acting key={key} {...q} />
    : room.phase === 'voting' ? <Voting key={key} {...q} /> : <Result key={key} {...q} />
}
type Q = P & { actor: string; sub: React.ReactNode; left: number; name: string; mine: boolean }
const gestureText = (on: boolean) => (on ? '声と表情、身振り手振りで演じます。' : '声と表情だけで演じます（身振り手振りはなし）。')

function useCard({ db, code, room, mine }: Q, on: boolean) {
  const [at, setAt] = useState<number | null>(null)
  useEffect(() => {
    if (!on || !mine) return
    let alive = true
    let timer = 0
    const load = () => db.get(A.turnPath(code, room.gameNo, room.turn)).then(
      (d) => { if (alive && d) setAt(d.at as number) }, () => { if (alive) timer = window.setTimeout(load, 1500) })
    void load()
    return () => { alive = false; clearTimeout(timer) }
  }, [db, code, room.gameNo, room.turn, mine, on])
  const theme = themeOf(room)
  return { index: at === null ? null : cardIndex(at, theme.options.length), setAt }
}
const Card = ({ i, text }: { i: number; text: string }) =>
  <div className="card"><p>あなたが演じるのは</p><Letter i={i} /><strong>{text}</strong></div>

function Ready(q: Q) {
  const { db, code, room, busy, run, mine, name, sub, isHost, actor, away } = q
  const theme = themeOf(room)
  const [open, setOpen] = useState(false)
  const [checked, setChecked] = useState(false)
  // 画面を開き直しても、引いたカードをもう一度確認できる
  const { index, setAt } = useCard(q, true)
  if (mine) return <Stage title="あなたの番です" sub={sub}>
    <Word theme={theme} />
    {open && index !== null ? <>
      <Card i={index} text={theme.options[index]} />
      <Button onClick={() => setOpen(false)}>カードを隠す</Button>
    </> : <div className="card back"><p>まわりの人に画面を見せないでください</p>
      <Button main={!checked} disabled={busy} onClick={() => run(async () => {
        if (index === null) setAt(await A.drawCard(db, code, room.gameNo, room.turn))
        setOpen(true); setChecked(true)
      })}>{checked ? 'カードをもう一度見る' : 'カードを確認'}</Button></div>}
    <p>{gestureText(room.settings.gesture)}言えるのは「{theme.word}」だけです。</p>
    <Button main={checked} disabled={busy || !checked} onClick={() => run(() => A.beginActing(db, code, room.turn))}>演技開始</Button>
    <h2>選択肢</h2><Options theme={theme} />
  </Stage>
  return <Stage title={<>{name}さんの番です</>} sub={sub}>
    <Word theme={theme} />
    <p className="wait" role="status">{name}さんがカードを確認しています。{gestureText(room.settings.gesture)}</p>
    <h2>この中のどれかを演じます</h2><Options theme={theme} />
    {isHost && <>{away(actor) && <p className="note">{name}さんの通信が切れているようです。</p>}
      <Confirm quiet disabled={busy} label={`${name}さんの番をとばす`} ask={`${name}さんの番をとばしますか？`} yes="とばす" onYes={() => run(() => A.goNext(db, code, room.turn))} /></>}
  </Stage>
}

function Acting(q: Q) {
  const { db, code, room, busy, run, mine, name, sub, isHost, left } = q
  const theme = themeOf(room)
  const { index } = useCard(q, true)
  const [show, setShow] = useState(true)
  const total = phaseLimit(room)
  if (mine) return <Stage title="演技スタート！" sub={sub}>
    <Clock left={left} total={total} />
    <Word theme={theme} small />
    {index !== null && show && <Card i={index} text={theme.options[index]} />}
    <Button main disabled={busy} onClick={() => run(() => A.openVoting(db, code, room.turn))}>演技おわり</Button>
    <Button quiet onClick={() => setShow(!show)}>{show ? 'カードを隠す' : 'カードを見る'}</Button>
  </Stage>
  return <Stage title={<>{name}さんを見て！</>} sub={sub}>
    <Clock left={left} total={total} />
    <Word theme={theme} small />
    <Options theme={theme} />
    {isHost && <Confirm quiet disabled={busy} label="タイマーをスキップ" ask="演技を終えて、回答に進みますか？" yes="回答に進む" onYes={() => run(() => A.openVoting(db, code, room.turn))} />}
  </Stage>
}

function Voting(q: Q) {
  const { db, code, room, me, busy, run, mine, name, sub, left } = q
  const theme = themeOf(room)
  const [pick, setPick] = useState<number | null>(null)
  const [mineVote, setMineVote] = useState<number | null>(null)
  const voted = room.voted.includes(me)
  const voters = room.active.filter((u) => u !== actorOf(room))
  const count = voters.filter((u) => room.voted.includes(u)).length
  const clock = <Clock left={left} total={phaseLimit(room)} />
  const tally = <p className="tally" role="status">回答した人 <b>{count}</b> / {voters.length}人{count < voters.length && `（あと${voters.length - count}人）`}</p>
  useEffect(() => {
    if (!voted || mineVote !== null) return
    db.get(`${A.turnPath(code, room.gameNo, room.turn)}/votes/${me}`).then((d) => { if (d) setMineVote(d.choice as number) }, () => {})
  }, [voted])
  if (mine) return <Stage title="みんなが回答中" sub={sub}>{clock}{tally}<p className="wait">おつかれさまでした！ 正解はまだ言わないでくださいね。</p></Stage>
  if (voted) return <Stage title="回答しました" sub={sub}>{clock}{tally}
    {mineVote !== null && <div className="card"><p>あなたの回答</p><Letter i={mineVote} /><strong>{theme.options[mineVote]}</strong></div>}
    <p className="wait">全員がそろうか、時間になると正解発表です。</p></Stage>
  return <Stage title={<>{name}さんの気持ちは？</>} sub={sub}>
    <Clock left={left} total={phaseLimit(room)} /><Word theme={theme} small />
    <div className="options choose" role="radiogroup" aria-label="回答を選ぶ">{theme.options.map((o, i) =>
      <button type="button" key={o} role="radio" aria-checked={pick === i} onClick={() => setPick(i)}><Letter i={i} /><span>{o}</span>{pick === i && <em>✓</em>}</button>)}</div>
    <div className="dock"><Button main disabled={pick === null || busy || left < -1500}
      onClick={() => run(async () => { await A.vote(db, code, room, pick!); setMineVote(pick) })}>
      {busy ? '送信中…' : pick === null ? '1つ選んでください' : `${LETTERS[pick]} で回答する`}</Button></div>
    {tally}
  </Stage>
}

function Result(q: Q) {
  const { db, code, room, me, busy, run, name, sub, isHost, actor, records } = q
  const theme = themeOf(room)
  const rec = records[room.turn]
  if (!rec || !q.ready) return <Stage title="正解発表" sub={sub}><p role="status">集計しています…</p></Stage>
  const s = scoreTurn(room, room.turn, rec)
  const voters = room.order.filter((u) => u !== actor)
  const last = nextTurn(room) === null
  return <Stage title="正解発表" sub={sub}>
    <div className="card win"><p>{name}さんの「{theme.word}」は</p>{s.answer !== null && <><Letter i={s.answer} /><strong>{theme.options[s.answer]}</strong></>}</div>
    <p className="tally">{s.correct.length === 0 ? '正解者なし！' : s.correct.length === voters.length ? '全員正解！' : <>正解者 <b>{s.correct.length}</b>人</>}
      {me !== actor && rec.votes[me] !== undefined && (s.correct.includes(me) ? '　あなたは正解です' : '　あなたは不正解です')}</p>
    {isHost && <Button main disabled={busy} onClick={() => run(() => A.goNext(db, code, room.turn))}>{last ? '最終結果を見る' : '次の演技へ'}</Button>}
    <section><h2>みんなの回答</h2><ul className="answers">{voters.map((u) => {
      const v = rec.votes[u]
      const ok = s.correct.includes(u)
      return <li key={u} className={ok ? 'ok' : ''}><b aria-hidden="true">{ok ? '○' : '×'}</b><span>{room.members[u]}{u === me && <em>あなた</em>}
        <small>{v === undefined ? '回答なし' : `${LETTERS[v]} ${theme.options[v] ?? ''}`}</small></span><strong>{ok ? `正解 ＋${room.settings.point}` : '不正解'}</strong></li>
    })}</ul><p>演技した{name}さんは ＋{s.gained[actor] ?? 0}点</p></section>
    <section><h2>現在の順位</h2><RankList ranks={ranking(room, records)} me={me} gained={s.gained} /></section>
    {!isHost && <p className="wait" role="status">ホストが「{last ? '最終結果を見る' : '次の演技へ'}」を押すと進みます。</p>}
  </Stage>
}

export function Final({ db, code, room, me, isHost, busy, run, records, ready, exit }: P & { exit: () => void }) {
  useEffect(() => { if (ready && room.settings.sound) sounds.win() }, [ready])
  if (!ready) return <Stage title="最終結果"><p role="status">集計しています…</p></Stage>
  const ranks = ranking(room, records)
  const top = ranks.filter((r) => r.rank === 1)
  return <Stage title="最終結果" sub="おつかれさまでした！">
    <div className="champion"><svg viewBox="0 0 120 74" aria-hidden="true"><path d="M14 66 6 18l26 20L60 6l28 32 26-20-8 48z" /><circle cx="6" cy="16" r="6" /><circle cx="60" cy="6" r="6" /><circle cx="114" cy="16" r="6" /></svg>
      <p>{top.length > 1 ? '同点優勝' : '優勝'}</p><strong>{top.map((t) => t.name).join('・')}</strong><p>{top[0].score}点</p></div>
    <h2>全員の順位</h2><RankList ranks={ranks} me={me} />
    {isHost ? <Button main disabled={busy} onClick={() => run(() => A.playAgain(db, code))}>もう一度遊ぶ</Button>
      : <p className="wait">ホストが「もう一度遊ぶ」を押すと、同じルームで続けられます。</p>}
    <Confirm disabled={busy} label="トップに戻る" ask="ルームを出て、トップに戻りますか？" yes="トップに戻る" onYes={exit} />
  </Stage>
}
