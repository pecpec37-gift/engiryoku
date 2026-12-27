import { initializeApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth'
import {
  arrayUnion, collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, getFirestore,
  onSnapshot, runTransaction, serverTimestamp, Timestamp, writeBatch, type Firestore,
} from 'firebase/firestore'
import { Append, NOW, type Data, type Db } from './types'

const KEYS = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'] as const
/** Firebase の画面に出る firebaseConfig を、そのまま貼り付けた文字列から読み取る */
export function parseConfig(text: string | undefined): Record<string, string> | null {
  const out: Record<string, string> = {}
  for (const k of KEYS) {
    const m = new RegExp(`["']?${k}["']?\\s*[:=]\\s*["']([^"']+)["']`).exec(text ?? '')
    if (m) out[k] = m[1]
  }
  return out.apiKey && out.projectId ? out : null
}

const encode = (d: Data) =>
  Object.fromEntries(Object.entries(d).map(([k, v]) =>
    [k, v === NOW ? serverTimestamp() : v instanceof Append ? arrayUnion(v.value) : v]))
const decode = (d: Data): Data =>
  Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v instanceof Timestamp ? v.toMillis() : v]))

export class FirebaseDb implements Db {
  constructor(private fs: Firestore, readonly uid: string) {}
  async get(path: string) {
    const s = await getDocFromServer(doc(this.fs, path))
    return s.exists() ? decode(s.data()) : null
  }
  async list(path: string) {
    const s = await getDocsFromServer(collection(this.fs, path))
    return Object.fromEntries(s.docs.map((d) => [d.id, decode(d.data())]))
  }
  async tx(path: string, fn: (d: Data | null) => Data | null, kind: 'set' | 'update' = 'update') {
    const ref = doc(this.fs, path)
    for (let round = 0; ; round++) {
      let read = ''
      try {
        await runTransaction(this.fs, async (t) => {
          const s = await t.get(ref)
          const old = s.exists() ? decode(s.data()) : null
          read = JSON.stringify(old)
          const out = fn(old)
          if (!out) return
          if (kind === 'set') t.set(ref, encode(out))
          else t.update(ref, encode(out))
        }, { maxAttempts: 15 })
        return
      } catch (e) {
        // 読んだ直後にほかの人が先に書くと、ルールは新しい内容と比べて「許可しない」と答える（全員が同時に入室したときなど）。
        // 内容が変わっていたときだけ、少し待って読み直す。変わっていなければ、本当に許可されていない
        if ((e as { code?: string }).code !== 'permission-denied' || round >= 20) throw e
        if (JSON.stringify(await this.get(path)) === read) throw e
        await new Promise((r) => setTimeout(r, 50 + Math.random() * 400))
      }
    }
  }
  async batch(ops: { kind: 'set' | 'update'; path: string; data: Data }[]) {
    const b = writeBatch(this.fs)
    for (const o of ops) {
      if (o.kind === 'set') b.set(doc(this.fs, o.path), encode(o.data))
      else b.update(doc(this.fs, o.path), encode(o.data))
    }
    await b.commit()
  }
  watch(path: string, cb: (d: Data | null, online: boolean) => void, err: (e: unknown) => void) {
    return onSnapshot(doc(this.fs, path), { includeMetadataChanges: true }, (s) => {
      // 圏外で始まったときの「見つからない」は、本当に無いのか分からないので伝えない
      if (!s.exists() && s.metadata.fromCache) return
      cb(s.exists() ? decode(s.data({ serverTimestamps: 'estimate' })) : null, !s.metadata.fromCache)
    }, err)
  }
  watchList(path: string, cb: (d: Record<string, Data>) => void, err: (e: unknown) => void) {
    return onSnapshot(collection(this.fs, path), (s) =>
      cb(Object.fromEntries(s.docs.map((d) => [d.id, decode(d.data({ serverTimestamps: 'estimate' }))]))), err)
  }
}

export async function openFirebase(config: Record<string, string>): Promise<Db> {
  const app = initializeApp(config)
  const auth = getAuth(app)
  const fs = getFirestore(app)
  if (import.meta.env.VITE_USE_EMULATOR === '1') {
    connectAuthEmulator(auth, `http://${location.hostname}:9099`, { disableWarnings: true })
    connectFirestoreEmulator(fs, location.hostname, 8080)
  }
  await auth.authStateReady()
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user
  return new FirebaseDb(fs, user.uid)
}
