import { useState } from 'react'
import { Back, Button, Stage } from './parts'

const Masks = () => <svg className="masks" viewBox="0 0 320 190" aria-hidden="true">
  <path className="beam" d="M160-20 20 190h280z" />
  <ellipse className="floor" cx="160" cy="176" rx="140" ry="13" />
  <g transform="translate(192 34) rotate(9)">
    <path className="m2" d="M2 6c30 11 62 11 92 0 6 58-10 100-46 112C12 106-4 64 2 6z" />
    <path className="l" d="M20 36c8-7 18-9 25-5M76 36c-8-7-18-9-25-5M24 52c6 5 12 5 18 1M72 52c-6 5-12 5-18 1M28 92c10-15 30-15 40 0" />
    <path className="tear" d="M27 62c7 10 7 17 0 18-7-1-7-8 0-18z" />
  </g>
  <g transform="translate(34 26) rotate(-9)">
    <path className="m1" d="M2 6c35 13 73 13 108 0 7 66-12 114-54 128C14 120-5 72 2 6z" />
    <path className="l" d="M20 46c8-13 22-13 29 0M63 46c8-13 22-13 29 0" />
    <path className="mouth" d="M22 72c22 9 46 9 68 0-3 24-16 36-34 36S25 96 22 72z" />
    <circle className="cheek" cx="20" cy="64" r="7" /><circle className="cheek" cx="92" cy="64" r="7" />
  </g>
</svg>

export const Top = ({ ready, go, demo }: { ready: boolean; go: (p: 'create' | 'join' | 'howto') => void; demo: () => void }) =>
  <main className="top">
    <div className="hero"><h1>演技力<br />選手権</h1><Masks /><p>同じセリフを、違う気持ちで。<br />どの気持ちか当てられるかな？</p></div>
    <div className="body">
      {ready ? <>
        <Button main onClick={() => go('create')}>ルームを作る</Button>
        <Button onClick={() => go('join')}>ルームに参加</Button>
      </> : <Button main onClick={demo}>ひとりでお試し</Button>}
      <Button onClick={() => go('howto')}>遊び方</Button>
      {!ready && <p className="note">みんなで遊ぶ「ルームを作る」「ルームに参加」は、Firebaseの設定が済むと表示されます。</p>}
      {ready && <Button quiet onClick={demo}>ひとりでお試し（練習用）</Button>}
      <a className="home" href="https://pecpec37-gift.github.io/portal/">← TomTom TOWNS</a>
    </div>
  </main>

export function NameForm({ mode, invited, busy, back, submit }:
  { mode: 'create' | 'join'; invited: string | null; busy: boolean; back: () => void; submit: (name: string, code: string) => void }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState(mode === 'join' ? invited ?? '' : '')
  const digits = (v: string) => v.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\D/g, '').slice(0, 6)
  return <Stage title={mode === 'create' ? 'ルームを作る' : 'ルームに参加'}>
    <form onSubmit={(e) => { e.preventDefault(); submit(name, code) }}>
      {mode === 'join' && <label>ルームコード（6桁）
        <input id="code" className="code" inputMode="numeric" autoComplete="off" value={code} placeholder="000000"
          onChange={(e) => setCode(digits(e.target.value))} /></label>}
      <label>ニックネーム（10文字まで）
        <input id="name" value={name} maxLength={10} autoComplete="nickname" placeholder="例：たろう" onChange={(e) => setName(e.target.value)} /></label>
      <Button main type="submit" disabled={busy || !name.trim() || (mode === 'join' && code.length < 6)}>
        {mode === 'create' ? 'ルームを作る' : '参加する'}</Button>
    </form>
    {mode === 'join' && <p className="note">QRコードで参加するときは、スマホのカメラでホストの画面のQRコードを写してください。</p>}
    <Back onClick={back}>トップに戻る</Back>
  </Stage>
}

const STEPS = [
  ['お題が出ます', '全員に同じセリフと、気持ちの選択肢（A・B・C…）が表示されます。'],
  ['演技者だけが、秘密のカードを見ます', '順番が来た人のスマホにだけ、演じる気持ちが出ます。まわりに見せないでください。'],
  ['声と表情で演じます', 'お題のセリフだけを使います。ほかの言葉やヒントは言えません。'],
  ['どの気持ちだったか当てます', 'ほかの全員が、自分のスマホで1つ選びます。回答は1人1回です。'],
  ['正解発表', '当てた人は1点。演技者は、当ててくれた人数だけ得点がもらえます。'],
  ['全員が演じたら、次のお題へ', '最後に合計点がいちばん高い人が優勝です。'],
]
export const HowTo = ({ back }: { back: () => void }) => <Stage title="遊び方" sub="3〜10名・1人1台のスマホで">
  <ol className="steps">{STEPS.map(([h, t]) => <li key={h}><h2>{h}</h2><p>{t}</p></li>)}</ol>
  <Button main onClick={back}>トップに戻る</Button>
</Stage>
