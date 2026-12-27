// 複数ブラウザの試験用。tests/sim/server.ts に HTTP でつなぐ。本番のビルドには含まれない。
import type { Data, Db, Op } from '../../src/db/types'
import { Append } from '../../src/db/types'

const post = async (body: object) => {
  const r = await fetch('http://localhost:8787', { method: 'POST', body: JSON.stringify(body) })
  const j = await r.json()
  if (j.error) throw Object.assign(new Error(j.error), { code: j.error })
  return j.value
}
export async function openRemote(): Promise<Db> {
  const uid = localStorage.uid ??= 'u' + crypto.randomUUID().slice(0, 8)
  const enc = (ops: Op[]) => ops.map((o) => ({ ...o, data: Object.fromEntries(Object.entries(o.data).map(([k, v]) => [k, v instanceof Append ? { append: v.value } : v])) }))
  const get = (path: string) => post({ op: 'get', uid, path })
  const poll = <T,>(op: string, path: string, cb: (d: T, on: boolean) => void) => {
    let last = '', stop = false
    const f = async () => {
      while (!stop) {
        try { const v = await post({ op, uid, path }); const s = JSON.stringify(v); if (!stop && s !== last) { last = s; cb(v, true) } }
        catch (e) { if (!stop && last && (e as { code?: string }).code !== 'permission-denied') { cb(JSON.parse(last), false); last = ' ' + last } }
        await new Promise((r) => setTimeout(r, 120))
      }
    }
    void f()
    return () => { stop = true }
  }
  return {
    uid, get, list: (path) => post({ op: 'list', uid, path }),
    async tx(path, fn, kind = 'update') {
      for (;;) {
        const old = await get(path)
        const data = fn(old as Data | null)
        if (!data) return
        if (await post({ op: 'commit', uid, ops: enc([{ kind, path, data }]), expect: { path, json: JSON.stringify(old) } })) return
      }
    },
    batch: (ops) => post({ op: 'commit', uid, ops: enc(ops) }),
    watch: (p, cb) => poll('get', p, cb), watchList: (p, cb) => poll('list', p, cb),
  }
}
