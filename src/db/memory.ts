// メモリー上の簡易データベース。「ひとりでお試し」と自動テストで使う。
import { Append, NOW, Denied, type Data, type Db, type Op } from './types'

export type Store = Map<string, Data>
export type Guard = {
  read(store: Store, uid: string, path: string, kind: 'get' | 'list', now: number): boolean
  write(before: Store, after: Store, uid: string, path: string, now: number): boolean
}
export class MemoryServer {
  docs: Store = new Map()
  /** テスト用：時計を進める */
  skew = 0
  private subs = new Set<() => void>()
  constructor(private guard?: Guard) {}
  now() { return Date.now() + this.skew }
  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn) } }
  private canRead(uid: string, path: string, kind: 'get' | 'list') {
    return !this.guard || this.guard.read(this.docs, uid, path, kind, this.now())
  }
  get(uid: string, path: string) {
    if (!this.canRead(uid, path, 'get')) throw new Denied()
    const d = this.docs.get(path)
    return d ? structuredClone(d) : null
  }
  list(uid: string, path: string) {
    if (!this.canRead(uid, path + '/*', 'list')) throw new Denied()
    const out: Record<string, Data> = {}
    for (const [k, v] of this.docs) {
      const id = k.slice(path.length + 1)
      if (k.startsWith(path + '/') && !id.includes('/')) out[id] = structuredClone(v)
    }
    return out
  }
  commit(uid: string, ops: Op[]) {
    const now = this.now()
    const after: Store = new Map(this.docs)
    for (const o of ops) {
      const old = after.get(o.path)
      if (o.kind === 'update' && !old) throw new Error('not-found')
      const next: Data = o.kind === 'set' ? {} : { ...old }
      for (const [k, v] of Object.entries(o.data))
        next[k] = v === NOW ? now : v instanceof Append ? [...new Set([...(next[k] as string[]), v.value])] : structuredClone(v)
      after.set(o.path, next)
    }
    if (this.guard) for (const o of ops) if (!this.guard.write(this.docs, after, uid, o.path, now)) throw new Denied()
    this.docs = after
    for (const f of [...this.subs]) f()
  }
}

export class MemoryDb implements Db {
  constructor(private s: MemoryServer, readonly uid: string) {}
  async get(p: string) { return this.s.get(this.uid, p) }
  async list(p: string) { return this.s.list(this.uid, p) }
  async tx(p: string, fn: (d: Data | null) => Data | null, kind: Op['kind'] = 'update') {
    const out = fn(this.s.get(this.uid, p))
    if (out) this.s.commit(this.uid, [{ kind, path: p, data: out }])
  }
  async batch(ops: Op[]) { this.s.commit(this.uid, ops) }
  private follow<T>(read: () => T, cb: (v: T) => void, err: (e: unknown) => void) {
    let last = ''
    let alive = true
    const run = () => queueMicrotask(() => {
      if (!alive) return
      try {
        const v = read()
        const s = JSON.stringify(v)
        if (s !== last) { last = s; cb(v) }
      } catch (e) { alive = false; err(e) }
    })
    run()
    const off = this.s.subscribe(run)
    return () => { alive = false; off() }
  }
  watch(p: string, cb: (d: Data | null, online: boolean) => void, err: (e: unknown) => void) {
    return this.follow(() => this.s.get(this.uid, p), (d) => cb(d, true), err)
  }
  watchList(p: string, cb: (d: Record<string, Data>) => void, err: (e: unknown) => void) {
    return this.follow(() => this.s.list(this.uid, p), cb, err)
  }
}
