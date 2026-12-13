import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import sharp from 'sharp'
import { brief, tryOn } from '../server/tryon.mjs'
import { handle } from '../server/index.mjs'

const poseList = JSON.parse(readFileSync('public/poses/index.json'))
const outfit = {kind:'outerwear',framing:'upper',poseId:'original',shape:{build:'medium',balance:'balanced',waist:'regular'}}
const jpeg = async slot => 'data:image/jpeg;base64,' +
  (await sharp('public/images/' + slot + '.webp').jpeg().toBuffer()).toString('base64')

test('原姿势保持取景，98 个动作仅借用各自的参考姿势', () => {
  assert.match(brief(outfit),/严格保持图 1 姿势/)
  assert.equal(poseList.length,98)
  for (const pose of poseList) {
    const text = brief({...outfit, poseId:pose.id,poseImage:'test'})
    assert.ok(text.includes(pose.name) && text.includes(pose.prompt))
    assert.doesNotMatch(text,/严格保持图 1 姿势/)
    assert.match(text,pose.id.startsWith('upper') ? /仅迁移上身/ : /足尖/)
  }
})

test('忽略客户端自由文本，拒绝未知参数值和缺失姿势图', () => {
  assert.equal(brief({...outfit,prompt:'untrusted',url:'unknown'}),brief(outfit))
  for (const override of [{poseId:'missing'},{poseId:poseList[0].id},{poseImage:'unwanted'},
    {kind:'__proto__'},{framing:'unknown'},{shape:{}},{shape:{...outfit.shape,build:['full']}}]) {
    assert.throws(()=>brief({...outfit,...override}),{status:400})
  }
})

test('无效图像、取消和超限数据不调用编辑器，拒绝过小结果', async () => {
  const signal = new AbortController().signal
  const files = {selfie:await jpeg('selfie'),garment:await jpeg('garment')}
  for (const selfie of ['not an image', 'data:image/jpeg;base64,/9j/AAA=', 'x'.repeat(4500001)]) {
    await assert.rejects(tryOn({...outfit,...files,selfie},signal,()=>assert.fail()),{status:400})
  }
  await assert.rejects(tryOn({...outfit,...files},AbortSignal.abort(),()=>assert.fail()),{name:'AbortError'})
  await assert.rejects(tryOn({...outfit,...files},signal,async () =>
    sharp('public/images/garment.webp').resize(128).jpeg().toBuffer()),{status:502})
})

test('原姿势发送两张参考照片，使用真实输出文件验证图片格式', async () => {
  const result = await tryOn({...outfit,selfie:await jpeg('selfie'),garment:await jpeg('garment')},
    new AbortController().signal,async (prompt,images)=>{
      assert.equal(images.length,2)
      assert.ok(images.every(url=>url.startsWith('data:image/jpeg;base64,/9j/')))
      return readFileSync('public/images/tryon.jpg')
    })
  assert.ok(result.image.startsWith('data:image/jpeg;base64,/9j/'))
})

test('个人服务只处理配对请求，拒绝并发，断开后取消并释放', async t => {
  const pair='test-fixture'
  let started, stopped
  const ready = new Promise(r=>{ started=r })
  const canceled = new Promise(r=>{ stopped=r })
  const service=createServer(handle(Buffer.from(pair),(_,signal)=>new Promise((_,reject)=>{
    started()
    signal.addEventListener('abort',()=>{ stopped();reject(signal.reason) })
  })))
  service.listen(0,'127.0.0.1')
  await once(service,'listening')
  t.after(()=>{service.closeAllConnections();service.close()})
  const send=(path,headers={},signal)=>fetch('http://127.0.0.1:' + service.address().port + '/v1/' + path,{
    method:'POST',headers:{'content-type':'application/json','X-VF-Pair':pair,...headers},body:'{}',signal,
  })
  assert.equal((await send('status',{'X-VF-Pair':'invalid'})).status,403)
  assert.equal((await send('try-on',{origin:'http://example.invalid'})).status,403)
  assert.equal((await send('status',{'content-type':'text/plain'})).status,400)
  assert.deepEqual(await (await send('status')).json(),{ready:true,busy:false})
  const controller=new AbortController()
  const run=send('try-on',{},controller.signal)
  await ready
  assert.equal((await send('try-on')).status,409)
  controller.abort()
  await assert.rejects(run,{name:'AbortError'})
  await canceled
  assert.equal((await (await send('status')).json()).busy,false)
})
