// firestore.rules を読み込んで評価する、テスト用の簡易エンジン。
// 本物のエミュレーターが使えない環境でも、実際のルールファイルそのものを試せるようにするためのもの。
import type { Data } from '../../src/db/types'
import type { Guard, Store } from '../../src/db/memory'

class TS { constructor(readonly ms: number) {} }
class Dur { constructor(readonly ms: number) {} }
class RSet { constructor(readonly v: unknown[]) {} }
class Diff { constructor(readonly a: Data, readonly b: Data) {} }
class PathV { constructor(readonly s: string) {} }
class RuleError extends Error {}
const bad = (m: string): never => { throw new RuleError(m) }

type Node = any
type Fn = { params: string[]; body: Node; scope: Match }
type Match = { segs: string[]; fns: Record<string, Fn>; allows: { ops: string[]; cond: Node }[]; kids: Match[]; parent?: Match }

const TOKEN = /\s*(?:\/\/[^\n]*\n\s*)*((?:'[^']*')|\d+|[A-Za-z_]\w*|\|\||&&|==|!=|<=|>=|\$\(|[-+*/%<>!?:.,;()[\]{}=])/y
export function parse(src: string): Match {
  const toks: { v: string; at: number }[] = []
  TOKEN.lastIndex = 0
  for (let m; (m = TOKEN.exec(src)); ) toks.push({ v: m[1], at: TOKEN.lastIndex - m[1].length })
  let i = 0
  const peek = (k = 0) => toks[i + k]?.v
  const eat = (v?: string) => {
    const t = toks[i++]
    if (!t || (v && t.v !== v)) throw new Error(`rules: '${v}' が必要（${t?.v}） 行 ${src.slice(0, t?.at).split('\n').length}`)
    return t.v
  }
  const expr = (): Node => {
    const c = bin(0)
    if (peek() !== '?') return c
    eat(); const a = expr(); eat(':'); return { k: 'if', c, a, b: expr() }
  }
  const LEVELS = [['||'], ['&&'], ['==', '!='], ['<', '<=', '>', '>=', 'in', 'is'], ['+', '-'], ['*', '/', '%']]
  const bin = (l: number): Node => {
    if (l === LEVELS.length) return unary()
    let a = bin(l + 1)
    while (LEVELS[l].includes(peek()!)) {
      const op = eat()
      a = op === 'is' ? { k: 'is', a, t: eat() } : { k: 'bin', op, a, b: bin(l + 1) }
    }
    return a
  }
  const unary = (): Node => (peek() === '!' ? (eat(), { k: 'not', a: unary() }) : postfix())
  const args = () => { const out: Node[] = []; eat('('); while (peek() !== ')') { out.push(expr()); if (peek() === ',') eat() } eat(')'); return out }
  const postfix = (): Node => {
    let a = primary()
    for (;;) {
      if (peek() === '.') { eat(); const n = eat(); a = peek() === '(' ? { k: 'method', a, n, args: args() } : { k: 'prop', a, n } }
      else if (peek() === '[') { eat(); const x = expr(); eat(']'); a = { k: 'index', a, i: x } }
      else return a
    }
  }
  const primary = (): Node => {
    const t = peek()!
    if (t === '(') { eat(); const e = expr(); eat(')'); return e }
    if (t === '[') { eat(); const v: Node[] = []; while (peek() !== ']') { v.push(expr()); if (peek() === ',') eat() } eat(']'); return { k: 'list', v } }
    if (t === '/') {
      const segs: Node[] = []
      while (peek() === '/') { eat(); if (peek() === '$(') { eat(); segs.push(expr()); eat(')') } else segs.push({ k: 'lit', v: eat() }) }
      return { k: 'path', segs }
    }
    eat()
    if (t[0] === "'") return { k: 'lit', v: t.slice(1, -1) }
    if (/^\d/.test(t)) return { k: 'lit', v: Number(t) }
    if (t === 'true' || t === 'false') return { k: 'lit', v: t === 'true' }
    if (t === 'null') return { k: 'lit', v: null }
    if (peek() === '(') return { k: 'call', n: t, args: args() }
    return { k: 'var', n: t }
  }
  const match = (parent?: Match): Match => {
    const segs: string[] = []
    while (peek() === '/') { eat(); if (peek() === '{') { eat(); segs.push(`{${eat()}}`); eat('}') } else segs.push(eat()) }
    const m: Match = { segs, fns: {}, allows: [], kids: [], parent }
    eat('{')
    while (peek() !== '}') {
      const w = eat()
      if (w === 'match') m.kids.push(match(m))
      else if (w === 'function') {
        const n = eat(); const params: string[] = []
        eat('('); while (peek() !== ')') { params.push(eat()); if (peek() === ',') eat() } eat(')')
        eat('{'); eat('return'); const body = expr(); eat(';'); eat('}')
        m.fns[n] = { params, body, scope: m }
      } else if (w === 'allow') {
        const ops = [eat()]; while (peek() === ',') { eat(); ops.push(eat()) }
        eat(':'); eat('if'); m.allows.push({ ops, cond: expr() }); eat(';')
      } else throw new Error('rules: ' + w)
    }
    eat('}')
    return m
  }
  eat('rules_version'); eat('='); eat(); eat(';'); eat('service'); eat(); eat('.'); eat(); eat('{'); eat('match')
  return match()
}

const typed = (d: Data): Data =>
  Object.fromEntries(Object.entries(d).map(([k, v]) => [k, ['at', 'phaseAt', 'createdAt'].includes(k) ? new TS(v as number) : v]))
const isMap = (v: unknown): v is Data => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype
function eq(a: any, b: any): boolean {
  if (a instanceof TS && b instanceof TS) return a.ms === b.ms
  if (a instanceof RSet && b instanceof RSet) return a.v.length === b.v.length && a.v.every((x) => b.v.some((y) => eq(x, y)))
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => eq(x, b[i]))
  if (isMap(a) && isMap(b)) { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => x in b && eq(a[x], b[x])) }
  return a === b
}

type Ctx = { vars: Record<string, unknown>; m: Match }
export class RulesEngine implements Guard {
  private root: Match
  /** 1回の判定で評価した式の数の最大（本番の上限は1000） */
  maxSteps = 0
  constructor(src: string) { this.root = parse(src) }

  private check(op: string, path: string, uid: string, now: number, before: Store, after: Store, listing = false) {
    const parts = ['databases', '(default)', 'documents', ...path.split('/')]
    const found: Ctx[] = []
    const walk = (m: Match, i: number, vars: Record<string, unknown>) => {
      const v = { ...vars }
      for (const s of m.segs) { if (i >= parts.length) return; if (s[0] === '{') v[s.slice(1, -1)] = parts[i]; else if (s !== parts[i]) return; i++ }
      if (i === parts.length) found.push({ vars: v, m })
      for (const k of m.kids) walk(k, i, v)
    }
    walk(this.root, 0, {})
    const doc = (s: Store) => { const d = s.get(path); return d ? { data: typed(d) } : null }
    let steps = 0
    const documents = (s: PathV) => s.s.replace('databases/(default)/documents/', '')
    const ev = (n: Node, c: Ctx): any => {
      steps++
      switch (n.k) {
        case 'lit': return n.v
        case 'list': return n.v.map((x: Node) => ev(x, c))
        case 'path': return new PathV(n.segs.map((x: Node) => String(ev(x, c))).join('/'))
        case 'var':
          if (n.n in c.vars) return c.vars[n.n]
          if (n.n === 'request') return { auth: { uid }, time: new TS(now), resource: op === 'create' || op === 'update' ? doc(after) : null }
          if (n.n === 'resource') return listing ? bad('一覧では resource を使っていない前提') : doc(before)
          return bad('未定義: ' + n.n)
        case 'if': { const t = ev(n.c, c); if (typeof t !== 'boolean') bad('?'); return ev(t ? n.a : n.b, c) }
        case 'not': { const v = ev(n.a, c); return typeof v === 'boolean' ? !v : bad('!') }
        case 'is': {
          const v = ev(n.a, c)
          return { string: typeof v === 'string', int: Number.isInteger(v), bool: typeof v === 'boolean' }[n.t as 'int'] ?? bad('is')
        }
        case 'prop': {
          const v = ev(n.a, c)
          return isMap(v) && n.n in v ? v[n.n] : bad('項目なし: ' + n.n)
        }
        case 'index': {
          const v = ev(n.a, c); const i = ev(n.i, c)
          if (Array.isArray(v) && i >= 0 && i < v.length) return v[i]
          return isMap(v) && i in v ? v[i] : bad('index')
        }
        case 'bin': return binop(n, c)
        case 'call': return call(n, c)
        case 'method':
          if (n.a.k === 'var' && n.a.n === 'duration') {
            const [v, u] = n.args.map((x: Node) => ev(x, c))
            return new Dur(v * { s: 1000, m: 60000, h: 3600000 }[u as 's'])
          }
          return method(ev(n.a, c), n.n, n.args.map((x: Node) => ev(x, c)), n)
      }
    }
    const binop = (n: Node, c: Ctx): any => {
      if (n.op === '&&' || n.op === '||') {
        const stop = n.op === '||'
        let err: unknown
        for (const side of [n.a, n.b]) {
          try { const v = ev(side, c); if (typeof v !== 'boolean') bad(n.op); if (v === stop) return stop } catch (e) { if (!(e instanceof RuleError)) throw e; err = e }
        }
        if (err) throw err
        return !stop
      }
      const a = ev(n.a, c); const b = ev(n.b, c)
      if (n.op === '==') return eq(a, b)
      if (n.op === '!=') return !eq(a, b)
      if (n.op === 'in') return Array.isArray(b) ? b.some((x) => eq(x, a)) : b instanceof RSet ? b.v.includes(a) : isMap(b) ? a in b : bad('in')
      if (a instanceof TS && b instanceof Dur) return new TS(a.ms + (n.op === '+' ? b.ms : -b.ms))
      const [x, y] = a instanceof TS && b instanceof TS ? [a.ms, b.ms] : typeof a === 'number' && typeof b === 'number' ? [a, b] : bad('型が違う ' + n.op)
      switch (n.op) {
        case '<': return x < y; case '<=': return x <= y; case '>': return x > y; case '>=': return x >= y
        case '+': return x + y; case '-': return x - y; case '*': return x * y; case '%': return y ? x % y : bad('%0')
      }
      return bad(n.op)
    }
    const call = (n: Node, c: Ctx): any => {
      const a = n.args.map((x: Node) => ev(x, c))
      if (n.n === 'get' || n.n === 'getAfter') { const d = (n.n === 'get' ? before : after).get(documents(a[0])); return d ? { data: typed(d) } : null }
      if (n.n === 'exists') return before.has(documents(a[0]))
      if (n.n === 'existsAfter') return after.has(documents(a[0]))
      if (n.n === 'int') return /^\d+$/.test(a[0]) ? Number(a[0]) : bad('int')
      if (n.n === 'string') return String(a[0])
      let m: Match | undefined = c.m
      while (m && !m.fns[n.n]) m = m.parent
      if (!m) throw new Error('関数なし: ' + n.n)
      const f = m.fns[n.n]
      return ev(f.body, { vars: { ...c.vars, ...Object.fromEntries(f.params.map((p, i) => [p, a[i]])) }, m: f.scope })
    }
    const method = (o: any, name: string, a: any[], n: Node): any => {
      if (Array.isArray(o)) {
        if (name === 'size') return o.length
        if (name === 'concat') return [...o, ...a[0]]
        if (name === 'hasAll') return items(a[0]).every((x) => o.includes(x))
      }
      if (o instanceof RSet) {
        if (name === 'hasOnly') return o.v.every((x) => items(a[0]).includes(x))
        if (name === 'hasAll') return items(a[0]).every((x) => o.v.includes(x))
      }
      if (typeof o === 'string') { if (name === 'size') return [...o].length; if (name === 'matches') return new RegExp(`^(?:${a[0]})$`).test(o) }
      if (o instanceof Diff) {
        const removed = Object.keys(o.b).filter((k) => !(k in o.a))
        if (name === 'removedKeys') return new RSet(removed)
        if (name === 'affectedKeys') return new RSet([...removed, ...Object.keys(o.a).filter((k) => !(k in o.b) || !eq(o.a[k], o.b[k]))])
      }
      if (isMap(o)) { if (name === 'keys') return new RSet(Object.keys(o)); if (name === 'diff') return new Diff(o, a[0]) }
      return bad(`メソッドなし: ${name} ${JSON.stringify(n.a)}`)
    }
    const items = (v: unknown): unknown[] => (Array.isArray(v) ? v : v instanceof RSet ? v.v : bad('list'))
    const ok = found.some((c) => c.m.allows.some((al) => {
      if (!al.ops.includes(op) && !(al.ops.includes('read') && (op === 'get' || op === 'list'))) return false
      steps = 0
      try { return ev(al.cond, c) === true } catch (e) { if (e instanceof RuleError) return false; throw e } finally { this.maxSteps = Math.max(this.maxSteps, steps) }
    }))
    return ok
  }
  read(store: Store, uid: string, path: string, kind: 'get' | 'list', now: number) {
    return this.check(kind, path, uid, now, store, store, kind === 'list')
  }
  write(before: Store, after: Store, uid: string, path: string, now: number) {
    return this.check(before.has(path) ? 'update' : 'create', path, uid, now, before, after)
  }
}
