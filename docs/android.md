# vFitting Android 客户端

vFitting 2.3.1 支持 Android 10 及以上，建议将 Android System WebView 更新到最新版。应用 ID 为 `com.vfitting.app`，版本号为 10，目标 API 为 35。

## 构建与安装

在项目根目录运行以下命令。Mac 需要 OpenSSL 3 和已登录且支持图像生成的 Codex CLI，开发测试使用 0.177.4。所需工具包括 Node.js 22.18+、JDK 17、Gradle 8.7、Android SDK Platform 35 和 Build Tools 35.0.0。可通过 `JAVA_HOME`、`ANDROID_HOME`、`GRADLE_BIN` 指定本机路径，最后一项指向 Gradle 可执行文件。也可将这些变量的 Bash 导出命令保存在项目根目录的 `.env.android.local`，构建脚本会读取该文件，Git 会忽略它。

```sh
npm ci
npm run pair
npm run android
```

脚本先编译前端，再将整个 `dist/` 作为 APK 资源。已有依赖缓存时，也可以执行 `npm run build && bash scripts/build-android.sh --offline`。

安装包位于 `android/app/build/outputs/apk/debug/app-debug.apk`。默认使用 Android 调试签名，仅供开发测试。此版本包含个人配对信息，仅限本人手机使用。请勿发布 APK。

```sh
apk=android/app/build/outputs/apk/debug/app-debug.apk
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --verbose "$apk"
"$ANDROID_HOME/platform-tools/adb" install -r "$apk"
```

## 运行与重连

安装后，保持手机 USB 调试已授权，Mac 端双击项目里的「连接试衣间.command」。也可以运行以下命令，保持终端打开。

```sh
npm run usb
npm run studio
```

- Mac 仅监听 127.0.0.1 的 43991 端口。手机通过 ADB reverse 连接该端口。连接多台设备时用 ANDROID_SERIAL 选择目标。拔插 USB 后需要重新运行连接脚本，若服务已启动，脚本会复用现有进程。
- `npm run pair` 用 OpenSSL 创建有效期 365 天的本机证书与随机配对串。已有配对时会复用。Gradle 仅复制 `.tryon-local/mobile/` 下的 vf-server.pem、vf-pair.txt。不要上传 `.tryon-local/` 及配对版 APK。若电脑更换、证书过期或配对串泄露，停止进程，移走旧目录，重新执行配对、打包、覆盖安装及启动。未配对构建只能查看界面。
- 这套方案针对个人开发试用。配对信息可从 APK 中提取，不能充当公开服务的用户认证。不要将本机服务或开发代理开放到网络。
- `server/engine.mjs` 在临时目录调用 Codex app-server。使用只读的临时会话，只接受对应会话和轮次的 imageGeneration 成图，忽略聊天正文。接口没有自定义模型、自由提示词或任意地址转发功能。Mac 使用电脑账号的生成额度，网络、额度、内容限制及 CLI 协议变更都可能影响可用性。
- 退出服务用 Ctrl+C。结束 USB 端口转发可执行 `adb reverse --remove tcp:43991`。

## 图片和数据

- 选择或更换自拍时触发[本机取景识别](poses.md)，使用最终裁剪图。识别器随 APK 安装，通过独立的 Web Worker 和 WebAssembly 在本机运行，仅读取同源静态资源，不调用 Mac 或 PAX。没有识别到人物或 WebView 不支持时可手动切换排序。
- 拍摄自拍或服装时，在系统相机中确认后，应用会将未裁剪的原图自动保存到系统相册的 `Pictures/vFitting` 目录。关闭裁剪页或移除试穿素材不会删除相册原图。取消拍摄和从相册选图都不会新增副本。
- 写入失败时应用会提示，保留本次裁剪所需的临时照片。原图保留相机写入的 EXIF 信息，上传的试穿素材由手机重新编码。手动保存的试穿结果也会写入上述目录。应用无需申请相机、广泛照片读取或存储写入权限。
- WebView 从 APK 本地资源加载页面，拦截外部跳转，禁止第三方脚本和子框架。使用同一签名覆盖升级后，应用启动时清理旧版服务密文及对应的 Android Keystore 条目。身材资料和试穿记录继续保留在本机。
- 应用直接使用 PAX 托管的 DeepSeek，无需配置 API Key。试穿时，Android 将含两张压缩照片和文字的 JSON 发往 `https://pax.azeapi.cn/model/mobile/chat/completions`，接收文字结果。
- PAX 请求上限为 3 MiB，响应上限为 1 MiB，总超时 210 秒。另允许固定的 `https://127.0.0.1:43991/v1/status` 和 `/v1/try-on` 路由。后两者使用隔离的 TLS 信任与证书校验，不使用系统代理，携带个人配对信息。连接检查限时 5 秒，编辑限时 600 秒，请求上限 9 MiB，响应上限 12 MiB。
- 不转发页面提供的请求头，不跟随重定向，不自动重试。取消请求会中断连接，服务端可能已开始处理。

## 本机深度估算

两种预览共享同一张照片的处理任务与结果。关掉照片弹窗时取消任务并释放缓存。更换成图会重新估算。仅排序姿势时不加载深度网络。

1. [分割与取景](../src/person.ts)使用长边至多 896 的图像，输入宽度对齐到 4，保证单通道分割结果可读。Android 同时将长边 336、宽高为 14 的倍数的内存缩略图交给[原生推理线程](../android/app/src/main/java/com/vfitting/app/DepthEstimator.java)。
2. APK 内置约 27 MB 的 [Depth Anything V2 Small 量化模型](https://huggingface.co/onnx-community/depth-anything-v2-small/blob/main/onnx/model_quantized.onnx)，通过 ONNX Runtime Android 1.23.2 从未压缩的 APK 资源映射。浏览器或原生不可用时在[本地 worker](../src/depth/web.ts)使用 ONNX Runtime Web 1.21.0。模型、校验值和运行时许可见 [public/models](../public/models/LICENSE.txt)。
3. [深度标定](../src/depth/field.ts)排除轮廓边缘的背景样本，按肩宽和主体内部的深度范围换算起伏，消减拍摄俯仰带来的整体倾斜。背景单独估算 41 × 57 个深度点。若前景深度变化不足或模型加载失败，转为关节与轮廓估算，显示「简化预览」。可检查画布的 `data-depth` 属性，`native`、`wasm`、`estimate` 分别对应原生、浏览器和简化路径。
4. 试穿图、缩略图和估算结果均在设备内处理。仅生成新的试穿图需要配对电脑。预览不会将深度图、网格或传感器数据写入相册。

## 3D Live

[结果页和历史记录](../src/History.tsx)只对当前显示的 AI 成图启用动态效果，首页示例的两张成图共用相同逻辑。先显示原图，再在后台计算景深。放大、对比原照或商品图、进入其他预览或关闭页面会释放当前画布。当前弹窗只在内存中缓存最近一次的网格和补全背景，避免全屏时重复计算。轻点左上角开关切换动效，长按开关进入全屏。手动关闭的状态在本次弹窗内保留。

1. [本机识别线程](../src/framing.worker.ts)提取人物和[补全背景](../src/live/background.ts)。用扩大后的轮廓移除背景中的人物与发丝，逐级插值补齐空洞，再根据原图与背景的色差恢复可见发丝。
2. [Live 渲染器](../src/live/renderer.ts)使用 WebGL 2，在人物网格和后景上分别重投影。镜头围绕主体转动，侧光随曲面法线调整，后景接收柔和投影。全身图额外估计脚下的地面。镜头按留白控制推进幅度，回正时显示完整照片。原图无法提供被挡住的景物，复杂背景、半透明面料与发丝边缘仍可能有偏差。
3. [播放与手势](../src/live/Live.tsx)支持一次播放、长按重播、循环、拖动与方向键。系统偏好减少动态时初始为静态。没有传感器时可以手动操作。无法分割人物或缺少 WebGL 2 时仍可看原图。录入历史与保存到相册的都是静态试穿图。
4. [倾斜控制](../android/app/src/main/java/com/vfitting/app/LiveTilt.java)在 Android 前台监听相对姿态，初始角度为原点。相对倾斜约 15° 达到最大位移，过滤手抖后以每秒至多 30 次的频率更新页面。关闭跟随、退出动效或切到后台会解除监听。不保存角度、网格或背景，不额外上传照片。

## 单图 3D 预览

实现参考了本地 Forma 与 Sculta 源码中的截面放样和多视角渲染思路。两份参考代码均为 Sculta 的不同提交，提供已有几何的建模和渲染。vFitting 独立构建试穿图表面，APK 无需打包它们的运行库。

1. 点「3D 预览」时复用 Live 已经算好或正在处理的场景。若尚未开始分析，才创建新任务。
2. [网格构建](../src/volume/mesh.ts)结合深度网络输出、可见关节、躯干与四肢截面、轮廓内距离估算朝向镜头的表面。网格每边至多 320 个采样点，保留图片纹理坐标和法线。相对深度仅用于预览，不能用于尺码测量。
3. [WebGL 2 渲染](../src/volume/renderer.ts)使用成图作为纹理，使用[透视投影与侧光](../src/volume/optics.ts)呈现近远差异。预览中会根据相机方向投射柔和侧影，全身图另加脚下的接触阴影。相邻采样点之间限制深度变化，双眼和面颊共用平滑曲面。左右可转 22°，上下可转 10°，支持 1 至 3 倍缩放。识别失败或设备不支持 WebGL 2 时可以直接返回照片。退出预览会停止当前画布的绘制，释放显存，不写入额外的试穿记录。

## 页面与 Android 的接口

页面可通过 `window.VFNative` 检测 Android 环境。

| 方法 | 行为 |
| --- | --- |
| `post(id, url, headersJson, bodyJson)` | 向 PAX 或配对电脑的指定接口提交 JSON，回传 HTTP 状态与响应正文。`headersJson` 为兼容旧调用而保留，传入值会被忽略 |
| `depth(id, jpegDataUrl)` | 仅在本机估算深度，成功返回按行排列的单通道 8 位数据的 Base64 编码 |
| `cancel(id)` | 取消相应的网络请求或深度估算任务 |
| `save(id, imageDataUrl)` | 异步保存 JPEG、PNG 或 WebP，成功返回 200 |
| `startLiveTilt()` | 有可用传感器时返回 true，以 `window.vfLiveTilt(x,y)` 更新相对视角。两轴范围为 -1 至 1，向右、向下为正 |
| `stopLiveTilt()` | 关闭跟随并注销传感器 |

网络和保存的异步结果通过 `window.vfReply(id, status, body, more)` 按顺序返回。more 为真时等待下一片，拼接完整后解析。每次请求使用唯一 ID。状态码为 0 时正文为本地错误信息。系统返回键调用 `window.vfBack()`，页面应同步返回布尔值。页面未处理时应用进入后台。

## 可选的真机换装验证

普通测试使用模拟响应。以下测试单独安装 Android 测试包，调用真实 PAX 和 Mac 图像服务，消耗账号额度，仅在本人授权的测试手机上执行。测试使用独立 WebView 数据目录、包内的虚构人物和针织衫，填写示例身材，选择单手叉腰，运行完整流程并检查结果尺寸。测试包没有桌面图标，可使用以下 VFITTING_LIVE 模式。

| 模式 | 验证内容 | 调用生图 |
| --- | --- | --- |
| `album` | 将包内 JPEG 当作相机原图，核对系统相册路径、发布状态和文件内容，仅删除刚创建的测试照片 | 否 |
| `poses` | 模拟试穿服务离线，先后使用包内半身照和全身照，检查首页和全部 98 个动作的顺序 | 否 |
| `connection` | 验证配对连接及页面关闭 | 否 |
| `defaults` | 不上传任何图片，点生成，验证自动使用两张默认示例素材和原姿势 | 是 |
| `yes` | 选择内置图片，切换至单手叉腰，确认后生成 | 是 |

```sh
"$GRADLE_BIN" -p android :app:assembleDebugAndroidTest
adb="$ANDROID_HOME/platform-tools/adb"
"$adb" install -t android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
"$adb" shell am instrument -w -e VFITTING_LIVE yes com.vfitting.app.test/com.vfitting.app.TryOnLive
# 确认返回 PASS 后再读取本次生成的示例图
mkdir -p artifacts
"$adb" exec-out run-as com.vfitting.app cat cache/vf-live.jpg > artifacts/vf-live.jpg
"$adb" uninstall com.vfitting.app.test
"$adb" shell am start -n com.vfitting.app/.MainActivity
```
