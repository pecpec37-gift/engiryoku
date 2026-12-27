// データベースの差し替え口。本番は Firebase、お試しとテストはメモリー上の簡易版を使う。
export const NOW = '__now__' as const // 書き込み時にサーバー時刻へ置きかわる
export class Append { constructor(readonly value: string) {} } // 配列の末尾に1つ追加する

export type Data = Record<string, unknown>
export type Op = { kind: 'set' | 'update'; path: string; data: Data }
export type Unsub = () => void

/** 時刻はすべてミリ秒の数値で受け渡しする */
export interface Db {
  readonly uid: string
  get(path: string): Promise<Data | null>
  list(path: string): Promise<Record<string, Data>>
  /** 読んで→計算して→書く、をひとまとまりで行う。fn が null を返したら何もしない */
  tx(path: string, fn: (d: Data | null) => Op['data'] | null, kind?: Op['kind']): Promise<void>
  batch(ops: Op[]): Promise<void>
  /** online=false は、通信が切れていて手元の古い情報を見せていることを表す */
  watch(path: string, cb: (d: Data | null, online: boolean) => void, err: (e: unknown) => void): Unsub
  watchList(path: string, cb: (d: Record<string, Data>) => void, err: (e: unknown) => void): Unsub
}
export class Denied extends Error { constructor(m = 'permission-denied') { super(m) } }
