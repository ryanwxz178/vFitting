# vFitting Android 客户端

支持 Android 10 及以上，建议将 Android System WebView 更新到最新版。应用 ID 为 `com.vfitting.app`，目标 API 为 35。

## 构建与安装

在项目根目录运行以下命令。所需工具包括 Node.js 22.18+、JDK 17、Gradle 8.7、Android SDK Platform 35 和 Build Tools 35.0.0。可通过 `JAVA_HOME`、`ANDROID_HOME`、`GRADLE_BIN` 指定本机路径，最后一项指向 Gradle 可执行文件。也可将这些变量的 Bash 导出命令保存在项目根目录的 `.env.android.local`，构建脚本会读取该文件，Git 会忽略它。

```sh
npm ci
npm run android
```

脚本先编译前端，再将整个 `dist/` 作为 APK 资源。已有依赖缓存时，也可以执行 `npm run build && bash scripts/build-android.sh --offline`。

安装包位于 `android/app/build/outputs/apk/debug/app-debug.apk`。默认使用 Android 调试签名，仅供开发测试。正式分发需要单独准备发布签名。

```sh
apk=android/app/build/outputs/apk/debug/app-debug.apk
"$ANDROID_HOME/build-tools/35.0.0/apksigner" verify --verbose "$apk"
"$ANDROID_HOME/platform-tools/adb" install -r "$apk"
```

## 图片和数据

- 应用通过系统选择器获取单张图片。拍照时调用系统相机，由相机应用决定是否遵循前后镜头提示。照片暂存于应用私有缓存，下次拍照、页面所属 Activity 销毁或应用重新启动时清理。
- 保存结果会写入系统相册的 `Pictures/vFitting` 目录。应用无需申请相机、广泛照片读取或存储写入权限。
- WebView 从 APK 本地资源加载页面，拦截外部跳转，禁止第三方脚本和子框架。Android Keystore 保护 API Key 的加密密钥，私有配置文件仅存储密文和随机初始向量。
- 原生生成请求只接受豆包 Seedream 或 Google Gemini 的指定 HTTPS 接口，不跟随重定向。总超时 210 秒，单次响应上限 24 MiB。取消请求会中断本地连接，服务商可能已开始处理。

## 页面与 Android 的接口

页面可通过 `window.VFNative` 检测 Android 环境，参数均为字符串。

| 方法 | 行为 |
| --- | --- |
| `setKey(key)` | 同步返回保存是否成功，空字符串清除密钥 |
| `getKey()` | 同步返回密钥，无密钥时返回空字符串 |
| `post(id, url, headersJson, bodyJson)` | 异步提交 JSON 请求，回传 HTTP 状态与响应正文 |
| `cancel(id)` | 取消相应的网络请求 |
| `save(id, imageDataUrl)` | 异步保存 JPEG、PNG 或 WebP，成功返回 200 |

异步结果通过 `window.vfReply(id, status, body)` 返回。每次请求使用唯一 ID。状态码为 0 时正文为本地错误信息。系统返回键调用 `window.vfBack()`，页面应同步返回布尔值。页面未处理时应用进入后台。
