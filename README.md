# vFitting

手机虚拟试衣间。上传自拍和准备购买的服装图片，选择姿势，生成自己的试穿拼贴图。提供 Android 10+ 安装包构建工程和手机网页。

<p>
  <img width="24%" src="docs/screens/home.jpg" alt="试衣间首页">
  <img width="24%" src="docs/screens/poses.jpg" alt="搜索和筛选姿势">
  <img width="24%" src="docs/screens/settings.jpg" alt="填写身材数据">
  <img width="24%" src="docs/screens/example.jpg" alt="预置试穿示例">
</p>

## 第一次试穿

1. 打开右上角的「设置」，填写身高、体重、胸围、腰围和臀围。体重用公斤，其余用厘米，支持一位小数。缺少任一项或数据无效时无法生成。
2. 拍摄或上传一张无遮挡的单人自拍和一张商品图。支持淘宝、京东、拼多多等平台的商品截图，拖动裁剪框四角可去掉其他商品、价格和个人信息。
3. 选择姿势，点「生成试穿图」并确认发送。可在试穿记录中回看、保存和删除生成的图片。

默认使用 PAX 托管的 DeepSeek Flash，用户无需选择模型或填写 API Key。DeepSeek 识别人脸和衣服区域、衣物类型、袖长、版型及主色，返回结构化文字。手机再用自拍和服装的原始像素、姿势关节点及身材数据生成 1080 × 1440 的 JPEG 拼贴图。

首页「查看示例」展示这套流程的[实际效果](public/images/preview.jpg)。这是二维搭配预览，身体轮廓、鞋子和配套衣物由程序绘制。只上传正面图时背面细节无法还原，宽松服装、遮挡、复杂背景和非常规姿势可能影响贴合度。建议选用清晰正面自拍和单件平铺商品图。购买时请参考商品实测尺寸。

## 构建运行

使用 Node.js 22.18+。开发时运行以下命令，Vite 会打印预览地址。

```sh
npm ci
npm run dev
```

- **Android**　准备 JDK 17、Gradle 8.7、Android SDK 35 后，执行 `npm run android`。调试包输出到 `android/app/build/outputs/apk/debug/app-debug.apk`。详见 [Android 构建和安装](docs/android.md)。
- **手机网页**　执行 `npm run build`，将 `dist/` 部署到 HTTPS 根路径。PAX 未开放跨域预检，网站需反向代理同源的 `POST /model/mobile/chat/completions` 到 `https://pax.azeapi.cn/model/mobile/chat/completions`，转发时去掉 Cookie 和 Authorization，请求上限至少 3 MiB，不记录正文。Vite 开发和预览已配置代理。Android 应用通过原生接口直连 PAX。
- **测试**　`npm test` 运行单元测试，`npm run test:e2e` 使用本机 Chrome 运行 Playwright 手机视口测试。所有测试均用本地图片和模拟回包，不需要真实密钥。

## 数据与隐私

- 裁剪和压缩在本机完成，确认生成后才将两张 JPEG 缩略图、姿势名称和随机应用标识发送给 PAX。应用标识用于管理调用额度，不读取手机硬件标识。请只使用有权上传的照片。
- 识图请求使用 PAX 手机端协议，模型固定为 `deepseek-flash`，不发送任何 API 密钥，受 PAX 服务配额及可用性限制。五项身材数据只参与本地合成，不发送到云端。
- 本机保留身材数据和最近 12 张结果，可在设置和试穿记录中分别删除。升级自 1.0.0 时清除已停用的服务配置和密钥，保留身材数据和试穿记录。

## 姿势与素材

采用 [PoseWear](https://github.com/atuizz/posewear) 默认开放的 98 个单人动作，包括 73 个全身动作和 25 个上半身手势，使用独立绘制的本地参考图。应用可离线浏览姿势，生成需要联网。详见[姿势清单与来源](docs/poses.md)、[原项目许可](public/poses/LICENSE.txt)和[示例素材与提示词](docs/artwork.md)。
