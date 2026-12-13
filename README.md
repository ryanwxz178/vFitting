# vFitting

手机虚拟试衣间。上传自拍和准备购买的服装图片，选择姿势，生成自己的试穿照。提供 Android 10+ 安装包构建工程和手机网页。

<p>
  <img width="24%" src="docs/screens/home.jpg" alt="试衣间首页">
  <img width="24%" src="docs/screens/poses.jpg" alt="搜索和筛选姿势">
  <img width="24%" src="docs/screens/settings.jpg" alt="填写身材数据和生成服务">
  <img width="24%" src="docs/screens/example.jpg" alt="预置试穿示例">
</p>

## 第一次试穿

1. 打开右上角的「设置」，填写身高、体重、胸围、腰围和臀围。体重用公斤，其余用厘米，支持一位小数。缺少任一项或数据无效时无法生成。
2. 选择 [豆包 Seedream](https://docs.volcengine.com/docs/ark/image-generation-tutorial?lang=zh) 或 [Google Gemini](https://ai.google.dev/gemini-api/docs/image-generation)，输入自己已开通多图生成权限的 API Key。可以先保存身材数据，稍后再填密钥。
3. 拍摄或上传一张无遮挡的单人自拍和一张商品图。支持淘宝、京东、拼多多等平台的商品截图，拖动裁剪框四角可去掉其他商品、价格和个人信息。
4. 选择姿势，点「生成试穿图」并确认发送。服务商可能收费。可在试穿记录中回看、保存和删除生成的图片。

首页「查看示例」展示预先制作的样图。实际生成会同时提交自拍、服装图、姿势参考图和含五项身材数据的描述。结果受模型和输入质量影响，只供搭配参考，选购尺码请核对商品的实测数据。

## 构建运行

使用 Node.js 22.18+。开发时运行以下命令，Vite 会打印预览地址。

```sh
npm ci
npm run dev
```

- **Android**　准备 JDK 17、Gradle 8.7、Android SDK 35 后，执行 `npm run android`。调试包输出到 `android/app/build/outputs/apk/debug/app-debug.apk`。详见 [Android 构建和安装](docs/android.md)。
- **手机网页**　执行 `npm run build`，将 `dist/` 部署到 HTTPS 站点根路径。网页直接请求所选服务，需服务端支持浏览器跨域访问。Android 版通过原生网络接口发送。
- **测试**　`npm test` 运行单元测试，`npm run test:e2e` 使用本机 Chrome 运行 Playwright 手机视口测试。所有测试均用本地图片和模拟回包，不需要真实密钥。

## 数据与隐私

- 应用没有内置密钥或业务中转服务器。默认模型为 `doubao-seedream-5-5-261028` 和 `gemini-3.1-flash-image`，可在「模型设置」里修改。一次只使用一个服务，切换服务时不会自动把密钥交给另一家。
- 选图后在本地裁剪、压缩，确认生成才向所选服务商发送请求。上传前请确认有权使用图片，并了解该服务商的数据政策。
- 本机保存身材数据和最近 12 张试穿结果。可在设置里清除身材数据和密钥，在试穿记录中单独删除图片。Android 版通过系统 Keystore 保护密钥，网页版仅在标签页会话中保存密钥。

## 姿势与素材

采用 [PoseWear](https://github.com/atuizz/posewear) 默认开放的 98 个单人动作，包括 73 个全身动作和 25 个上半身手势，使用独立绘制的本地参考图。应用可离线浏览姿势，生成需要联网。详见[姿势清单与来源](docs/poses.md)、[原项目许可](public/poses/LICENSE.txt)和[示例素材与提示词](docs/artwork.md)。
