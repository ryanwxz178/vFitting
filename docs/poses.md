# 试穿姿势与来源

[姿势目录](../public/poses/index.json) 采用 [PoseWear](https://github.com/atuizz/posewear) 的[公开数据](https://posewear.pages.dev/assets/poses.2383bf449f.json)，保留每项的原始 ID、中文名称、分类和英文动作说明。英文提示为上半身动作标明手势范围。应用独立开发，PoseWear 的版权声明和 MIT 许可随包保存在 [LICENSE.txt](../public/poses/LICENSE.txt)。

## 收录范围

与参考项目的默认姿势列表一致，沿用 [build.py](https://github.com/atuizz/posewear/blob/main/build.py) 的成人内容标记 `a`，以及 [app.js](https://github.com/atuizz/posewear/blob/main/src/app.js) 的默认过滤规则。原目录有 288 个动作，其中 98 个默认可见，含 73 个全身标准动作和 25 个上半身手势。其余 190 项均带成人标记，含 55 个双人互动动作。深度图、不同相机角度均属于同一动作的其他参考方式，未重复计数。

| 类别 | 数量 |
| --- | ---: |
| 站姿 | 14 |
| 坐姿 | 14 |
| 跪立 | 10 |
| 侧坐·鸭子坐 | 8 |
| 躺卧 | 9 |
| 蹲姿 | 6 |
| 前倾 | 6 |
| 后仰 | 3 |
| 扭身 | 3 |
| 可爱 | 25 |

## 按自拍取景排序

「原姿势」固定在首页第一位。选好或重新裁剪自拍后，首页和「全部姿势」优先展示匹配取景的动作，保留每组原有的顺序。已选的动作会留在首页。更换商品不触发重排，移除自拍会恢复初始顺序。

<p>
  <img width="37%" src="screens/upper.jpg" alt="上传半身照后优先显示手势">
  <img width="37%" src="screens/full.jpg" alt="上传全身照后优先显示全身动作">
</p>

手机使用 [MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web) 识别人体关键点。只计算一次，完成后关闭识别线程，不保留关键点。检测到头部或肩膀后，根据膝盖、脚踝和足部的位置与可见度判断取景。头肩照归入半身组。腿脚被遮挡时可能误判，点「半身优先」或「全身优先」可改顺序。未识别出人物时，点「默认排序」可手动选择。

随包提供 [Pose Landmarker Lite float16 v1](https://huggingface.co/litert-community/MediaPipe-PoseLandmarker-Lite) 和[许可文件](../public/models/LICENSE.txt)。模型取自 `expo-mediapipe-pose@0.5.2` 随附的原始文件，SHA-256 与上游公布的 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a` 一致，单元测试会校验该值。运行时脚本和 WebAssembly 由 Vite 从锁定版本的 `@mediapipe/tasks-vision` 打包。

## 姿势参考图

上游[ギア的姿势库](https://ai-pose-gallery.pages.dev/)在「注意点」中列出图片使用限制，包括禁止批量下载、转载和用于表现真实人物或未成年人。vFitting 只使用上述动作文本，按文字描述独立绘制 98 张矢量示意图。应用不下载、打包或引用该图库的图像。示意图表达主体动作，肢体细节、比例与参考项目图像可能有差异。

`thumb` 和 `reference` 指向同一张本地 SVG。原姿势直接使用人像与商品两张照片。选中动作时，手机将对应单张示意图转为白底 JPEG，作为第三张参考图，由 Mac 根据姿势 ID 从目录中读取动作描述。可离线运行 `node scripts/sync-poses.mjs --check` 校验插画。常用动作的独立展示素材见[示例素材说明](artwork.md)。

## 更新

构建和运行都使用仓库内的成品，无需联网同步姿势。维护者可在项目根目录执行 `node scripts/sync-poses.mjs`，使用 Node.js 和 curl 拉取固定版本的 JSON 数据并校验 SHA-256，随后按 [插画脚本](../scripts/sync-poses.art.mjs) 中的动作坐标重新绘图。

如需升级数据版本，先核对源目录的标记、ID 和动作含义，按需更新插画坐标、数据指纹和预期数量。同步脚本会检查必填字段、重复 ID 与重复图形。
