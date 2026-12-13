import { readFileSync } from 'node:fs'
import { request } from 'node:https'
import { defineConfig, type Connect } from 'vite'
import react from '@vitejs/plugin-react'

// Browser preview only. Pairing stays on the host, outside the client bundle.
// Never lend the local image account to LAN clients or cross-site requests.
const studio: Connect.NextHandleFunction = (req,res,next) => {
  if (req.url !== '/v1/status' && req.url !== '/v1/try-on') return next()
  const host = req.headers.host || ''
  if (req.method !== 'POST' || !/^application\/json(;|$)/i.test(req.headers['content-type'] || '')
    || !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '')
    || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) || req.headers.origin !== 'http://' + host) {
    res.writeHead(403).end()
    return
  }
  try {
    const ca = readFileSync('.tryon-local/mobile/vf-server.pem')
    const pair = readFileSync('.tryon-local/mobile/vf-pair.txt','utf8').trim()
    const upstream = request({hostname:'127.0.0.1', port:43991, path:req.url, method:'POST', ca,
      headers:{'X-VF-Pair':pair,'Content-Type':'application/json'}}, reply => {
      res.writeHead(reply.statusCode || 502, {'Content-Type':'application/json','Cache-Control':'no-store'})
      reply.pipe(res)
    })
    upstream.on('error', () => { if (!res.headersSent) res.writeHead(503); res.end() })
    res.once('close', () => upstream.destroy())
    req.pipe(upstream)
  } catch { res.writeHead(503).end() }
}

export default defineConfig({
  plugins: [react(), {
    name:'personal-usb-studio',
    configureServer(server) { server.middlewares.use(studio) },
    configurePreviewServer(server) { server.middlewares.use(studio) },
  }],
  build: { target: ['chrome100', 'safari16'] },
  worker: { format: 'es' },
  optimizeDeps: { include: ['@mediapipe/tasks-vision', 'onnxruntime-web/wasm'] },
  server: {
    fs: { deny: ['.env','.env.*','**/*.{crt,pem,key}','**/.git/**','**/.tryon-local/**','**/vf-pair.txt','**/tmp/**','**/android/**','**/artifacts/**'] },
    proxy: {
      '^/model/mobile/chat/completions$': {
        target: 'https://pax.azeapi.cn',
        changeOrigin: true,
        configure(proxy) {
          proxy.on('proxyReq', request => {
            for (const field of ['authorization', 'cookie', 'referer', 'origin']) request.removeHeader(field)
          })
        },
      },
    },
  },
})
