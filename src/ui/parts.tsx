import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LETTERS, type Rank, type Theme } from '../game'

export function Button({ main, danger, quiet, children, ...p }:
  { main?: boolean; danger?: boolean; quiet?: boolean; children: ReactNode; onClick?: () => void; disabled?: boolean; type?: 'submit' | 'button' }) {
  return <button type="button" className={[main && 'main', danger && 'danger', quiet && 'quiet'].filter(Boolean).join(' ')} {...p}>{children}</button>
}
export const Back = ({ onClick, children }: { onClick: () => void; children: ReactNode }) =>
  <Button quiet onClick={onClick}>{children}</Button>

/** 赤い幕の見出しがついた画面の枠 */
export const Stage = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children: ReactNode }) =>
  <main>
    <header className="curtain">{sub && <p>{sub}</p>}<h1>{title}</h1></header>
    <div className="body">{children}</div>
  </main>

export function Toast({ text, close }: { text: string; close: () => void }) {
  useEffect(() => {
    if (!text) return
    const t = setTimeout(close, 6000)
    return () => clearTimeout(t)
  }, [text, close])
  return text ? <div className="toast" role="alert"><span>{text}</span><button type="button" onClick={close}>閉じる</button></div> : null
}

/** 押しまちがいを防ぐ確認 */
export function Confirm({ label, ask, yes, danger, main, quiet, disabled, onYes }:
  { label: ReactNode; ask: ReactNode; yes: string; danger?: boolean; main?: boolean; quiet?: boolean; disabled?: boolean; onYes: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) box.current?.focus() }, [open])
  return <>
    <Button main={main} danger={danger} quiet={quiet} disabled={disabled} onClick={() => setOpen(true)}>{label}</Button>
    {open && <div className="veil" onClick={() => setOpen(false)}>
      <div className="dialog" role="dialog" aria-modal="true" tabIndex={-1} ref={box}
        onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
        <p>{ask}</p>
        <Button main danger={danger} onClick={() => { setOpen(false); onYes() }}>{yes}</Button>
        <Button onClick={() => setOpen(false)}>やめる</Button>
      </div>
    </div>}
  </>
}

export const Letter = ({ i }: { i: number }) => <b className="letter" aria-hidden="true">{LETTERS[i]}</b>
export const Options = ({ theme, answer }: { theme: Theme; answer?: number }) =>
  <ol className="options">{theme.options.map((o, i) =>
    <li key={o} className={answer === i ? 'answer' : ''}><Letter i={i} /><span>{o}</span></li>)}</ol>
export const Word = ({ theme, small }: { theme: Theme; small?: boolean }) =>
  <div className={small ? 'word small' : 'word'}><p>お題</p><strong style={small ? undefined : { fontSize: `clamp(34px, ${(88 / (theme.word.length + 1.6)).toFixed(1)}vw, 84px)` }}>「{theme.word}」</strong></div>

export function Clock({ left, total }: { left: number; total: number }) {
  const s = Math.min(total / 1000, Math.max(0, Math.ceil(left / 1000)))
  return <div className={s <= 5 ? 'clock soon' : 'clock'} role="timer" aria-label={`残り${s}秒`}>
    <p>{s === 0 ? '時間です' : '残り時間'}</p><strong>{s}<small>秒</small></strong>
    <i><i style={{ width: `${Math.max(0, Math.min(1, left / total)) * 100}%` }} /></i>
  </div>
}
export const RankList = ({ ranks, me, gained }: { ranks: Rank[]; me: string; gained?: Record<string, number> }) =>
  <ol className="ranks">{ranks.map((r) => <li key={r.uid} className={r.rank === 1 ? 'first' : ''}>
    <b>{r.rank}位</b><span>{r.name}{r.uid === me && <em>あなた</em>}</span>
    {gained && <small>{gained[r.uid] ? `＋${gained[r.uid]}` : '±0'}</small>}<strong>{r.score}点</strong></li>)}</ol>
