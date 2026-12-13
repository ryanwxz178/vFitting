#!/bin/bash
set -eu
cd "$(dirname "$0")"
export PATH="/usr/local/bin:/opt/homebrew/bin:/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS:$PATH"
if ! command -v node >/dev/null || ! command -v codex >/dev/null; then
  echo '请先安装 Node.js 和 Codex，并登录 Codex。'
  exit 1
fi
if [ ! -f .tryon-local/mobile/vf-server.pem ]; then
  echo '还没有与此电脑配对。请参阅 docs/android.md 完成首次打包。'
  exit 1
fi
bash scripts/usb.sh
if node --input-type=module <<'JS'
import https from 'node:https'
import { readFileSync } from 'node:fs'
const mobile = name=>readFileSync('.tryon-local/mobile/'+name)
const request = https.request({host:'127.0.0.1',port:43991,path:'/v1/status',method:'POST',ca:mobile('vf-server.pem'),
  headers:{'X-VF-Pair':mobile('vf-pair.txt').toString().trim(),'Content-Type':'application/json'}},res=>{
  res.resume()
  process.exitCode=res.statusCode===200 ? 0 : 1
})
request.setTimeout(3000,()=>request.destroy())
request.on('error',()=>process.exitCode=1)
request.end('{}')
JS
then
  echo '试穿服务已运行，请回到手机点底部的连接状态。'
else
  echo '即将启动试穿服务。使用时请保持这个终端窗口打开。'
  exec npm run studio
fi
