import { randomBytes, X509Certificate } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const cwd = fileURLToPath(new URL('../.tryon-local/',import.meta.url))
process.umask(0o077)
mkdirSync(cwd + 'mobile',{recursive:true})
const files = ['server.key','mobile/vf-server.pem','mobile/vf-pair.txt']
const present = files.map(name=>existsSync(cwd + name))
if (present.every(Boolean)) {
  const cert = new X509Certificate(readFileSync(cwd + files[1]))
  if (Date.parse(cert.validTo) < Date.now() || !cert.checkIP('127.0.0.1')) throw Error('证书不可用，请重新配对')
  console.log('沿用本机 USB 配对')
} else if (present.some(Boolean)) {
  throw Error('本地配对不完整，请备份 .tryon-local 后重新配对、打包')
} else {
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','365',
    '-subj','/CN=vFitting personal USB','-addext','subjectAltName=IP:127.0.0.1',
    '-addext','extendedKeyUsage=serverAuth','-keyout',files[0],'-out',files[1]],{cwd,stdio:'pipe'})
  writeFileSync(cwd + files[2], randomBytes(32).toString('hex') + '\n',{flag:'wx'})
  console.log('本机 USB 配对已创建。请仅在自己的手机上安装此 APK。')
}
