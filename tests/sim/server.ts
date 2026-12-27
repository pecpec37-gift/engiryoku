import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { MemoryServer } from '../../src/db/memory.ts'
import { Append } from '../../src/db/types.ts'
import { RulesEngine } from './rules.ts'

export function serve(port = 8787) {
  const s = new MemoryServer(new RulesEngine(readFileSync('firestore.rules', 'utf8')))
  return createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      let out: object
      try {
        const m = JSON.parse(body || '{}')
        let value: unknown = null
        if (m.op === 'get') value = s.get(m.uid, m.path)
        else if (m.op === 'list') value = s.list(m.uid, m.path)
        else if (m.op === 'commit') {
          if (m.expect && JSON.stringify(s.get(m.uid, m.expect.path)) !== m.expect.json) value = false
          else {
            for (const o of m.ops) for (const k in o.data) if (o.data[k]?.append) o.data[k] = new Append(o.data[k].append)
            s.commit(m.uid, m.ops); value = true
          }
        }
        out = { value }
      } catch (e) { out = { error: (e as Error).message } }
      res.setHeader('access-control-allow-origin', '*')
      res.end(JSON.stringify(out))
    })
  }).listen(port)
}
