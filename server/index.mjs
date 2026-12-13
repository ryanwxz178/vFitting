import { createServer } from 'node:https'
import { timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { ServiceError } from './engine.mjs'
import { tryOn } from './tryon.mjs'

const limit = 9 * 1024 * 1024
const config = name => readFileSync(new URL('../.tryon-local/'+name,import.meta.url))

async function payload(req) {
  if (Number(req.headers['content-length']) > limit) throw new ServiceError(413,'oversize')
  const bytes = []
  let length = 0
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    length += chunk.length
    if (length > limit) throw new ServiceError(413,'oversize')
    bytes.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(bytes).toString('utf8')) }
  catch { throw new ServiceError(400,'malformed') }
}

// No arbitrary prompt, URLs or model parameters from the client. The listener
// accepts one edit at a time and has no public/LAN binding or browser CORS.
export function handle(pair, edit = tryOn) {
  let busy = false
  return async (req,res) => {
    const send = (status,body) => {
      if (!res.destroyed) {
        res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'})
        res.end(JSON.stringify(body))
      }
    }
    const other = Buffer.from(req.headers['x-vf-pair'] || '')
    if (req.headers.origin || other.length !== pair.length || !timingSafeEqual(pair,other)) return send(403,{})
    if (req.method !== 'POST' || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) return send(400,{})
    if (req.url === '/v1/status') return send(200,{ready:true,busy})
    if (req.url !== '/v1/try-on') return send(404,{})
    if (busy) return send(409,{})
    busy = true
    const job = new AbortController()
    const deadline = AbortSignal.timeout(555000)
    const signal = AbortSignal.any([job.signal,deadline])
    res.once('close',()=>{ if (!res.writableEnded) job.abort() })
    try {
      const body = await payload(req)
      const result = await edit(body,signal)
      signal.throwIfAborted()
      send(200,result)
    } catch (e) {
      const status = deadline.aborted ? 504 : e instanceof ServiceError ? e.status : 502
      if (!job.signal.aborted) {
        console.error('vFitting',status,e instanceof ServiceError ? e.message : 'edit_failed')
        send(status,{})
      }
    } finally { busy = false }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const pair = Buffer.from(config('mobile/vf-pair.txt').toString().trim())
  if (pair.length !== 64) throw Error('请先执行 npm run pair')
  execFileSync('codex',['login','status'],{stdio:'ignore'})
  const server = createServer({key:config('server.key'),cert:config('mobile/vf-server.pem'),minVersion:'TLSv1.2',
    requestTimeout:60000,headersTimeout:10000}, handle(pair))
  server.listen(43991,'127.0.0.1',()=>console.log('vFitting · USB 试穿服务已启动，端口 43991'))
  for (const name of ['SIGTERM','SIGINT']) process.once(name,()=>{ server.close(); server.closeAllConnections() })
}
