import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// The mobile endpoint accepts native POSTs, but does not enable browser CORS.
export default defineConfig({
  plugins: [react()],
  build: { target: ['chrome100', 'safari16'] },
  server: {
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
