# RAW Image Viewer - 项目索引

本文件给在此仓库中工作的 AI 代理使用：说明项目做什么、代码在哪、改哪一处会牵动哪一处，以及哪些约定不能破坏。

## 项目概述

一个 VS Code 扩展，用来检查**没有文件头**的原始图像：传感器 RAW、MIPI 打包数据、YUV 序列，以及普通图片。

目标用户是相机、ISP 与图像算法工程师。他们的日常是：拿到一段来路不明的字节，判断它到底是什么格式，然后逐个像素核对。

### 核心能力

| 维度 | 支持范围 |
| --- | --- |
| 采样类型 | 单通道、拜耳（RGGB / BGGR / GRBG / GBRG）、YUV444 / YUV420 / YUV422 |
| 位深 | 8 / 10 / 12 / 14 / 16 |
| 存储方式 | 8 位容器、16 位容器（大端/小端）、MIPI RAW10 / RAW12 / RAW14 打包 |
| YUV 排布 | YUV、YVU、UYV、VUY、I420、YV12、NV12、NV21、YUYV、UYVY、YVYU、VYUY |
| 普通图片 | PNG、JPEG、BMP、GIF、WebP、AVIF |
| 界面语言 | 英文、简体中文（跟随 `vscode.env.language`） |

### 产品边界

- **只读**。扩展不写回文件。
- **本机**。文件通过 VS Code 文件系统 API 读取，不上传。
- **无头数据**。不解析相机厂商 RAW 容器（CR2/NEF/ARW 等），那是 LibRaw 的领域。

## 目录结构

```
raw-image-viewer/
├── src/                          # 扩展宿主（Node 端）
│   ├── extension/
│   │   ├── extension.ts          # activate / deactivate，注册命令
│   │   ├── provider.ts           # CustomReadonlyEditorProvider，列目录、发 init
│   │   └── document.ts           # 文档模型，读文件字节
│   ├── shared/
│   │   ├── constants.ts          # 视图类型、配置键、可查看扩展名、isViewableFile
│   │   └── types.ts              # 宿主与 webview 之间的消息协议
│   └── test/
│       ├── unit/                 # Node 直接跑（Mocha TDD）
│       ├── suite/                # VS Code 宿主内跑
│       ├── e2e/                  # vscode-extension-tester
│       ├── runUnitTests.ts
│       └── runTest.ts
├── webview/                      # Webview（浏览器端）
│   ├── src/
│   │   ├── core/                 # 纯逻辑，无 DOM
│   │   │   ├── types.ts          # RawFormat 与各种枚举
│   │   │   ├── formats.ts        # 修改格式的纯函数（withType/withStorage/…）
│   │   │   ├── layout.ts         # 行字节数、每像素字节数、YUV 排布计算
│   │   │   ├── parseName.ts      # 从文件名 + 大小推断格式
│   │   │   ├── analyze.ts        # 像素统计、自动量程、自动白平衡
│   │   │   ├── raw.ts            # 按格式读取采样值
│   │   │   └── errors.ts         # 带消息键的 AppError
│   │   ├── engine/               # WebGL2
│   │   │   ├── renderer.ts       # 纹理上传、两趟渲染
│   │   │   ├── shaders.ts        # GLSL：解拜耳、YUV、显示变换
│   │   │   └── palettes.ts       # 伪彩查找表
│   │   ├── ui/                   # React 组件
│   │   ├── i18n.ts               # 中英文消息表
│   │   ├── i18nContext.tsx       # 语言 store（useSyncExternalStore）
│   │   ├── vscode.ts             # 宿主桥接：acquireVsCodeApi、init 消息
│   │   ├── fileEntry.ts          # 文件序列的数据模型
│   │   ├── styles.css
│   │   └── main.tsx
│   ├── e2e/                      # Playwright（用真实构建产物）
│   ├── vite.config.ts
│   └── tsconfig.json
├── examples/                     # 样图（体积较大，见下文）
├── media/icon.png                # 扩展图标
└── docs/                         # CHANGELOG、发布说明、README 截图
```

## 技术架构

### 技术栈

- 宿主：TypeScript 5.4，CommonJS，Node 22（CI）
- Webview：React 19 + Vite 8 + TypeScript 7，WebGL2
- 测试：Mocha（单元/集成）、Playwright（webview E2E）、vscode-extension-tester（VS Code E2E）

### 数据流

```
用户双击 .raw
   ↓
VS Code 调 resolveCustomEditor()
   ↓
webview 加载 dist/webview/index.html（宿主注入 <base>）
   ↓
webview 发 {type:'ready'}
   ↓
宿主回 {type:'init', body:{fileName,size,uri,siblings,locale}}
   ↓
webview fetch(uri) 逐字节取回图像数据（不经 postMessage）
   ↓
parseName 推断格式 → raw.ts 切出采样 → WebGL2 渲染
```

**关键约定：文件字节永远不经过 `postMessage`。** 宿主只发 URI，webview 自己 `fetch`。4K RAW 单张 16 MB，走消息通道会卡死界面。改这条要非常小心。

## 核心文件说明

### Extension 层

| 文件 | 职责 | 改动影响 |
| --- | --- | --- |
| `extension.ts` | 注册命令、配置变化时提示重载 | 增删命令要同步 `package.json` 的 `contributes.commands` 和 `package.nls*.json` |
| `provider.ts` | 自定义编辑器；`listSiblings` 列同目录文件；`watchFolder` 报告文件落盘；`savePng` 写导出图 | 改消息协议要同步 `webview/src/vscode.ts` |
| `document.ts` | 只 `stat` 文件大小，**不读内容**；字节由 webview 自己 `fetch` | 不要加回 `readFile`，那是把 16 MB 帧读两遍 |

### Shared 层

- `constants.ts`：`VIEW_TYPE_*`、`CONFIG_KEYS`、`isViewableFile`。扩展名白名单只在这里维护。
- `types.ts`：`InitMessage`、`SiblingsMessage`、`ChangedMessage`、`SavePngMessage`、`SiblingFile`。**这是唯一的协议定义**，两边都不要各自重复声明。

### Webview 层

- `core/` 是纯函数，可以脱离浏览器测试；不要在这里引入 DOM 或 React。
- 内存策略：只有当前、对照（A/B）和最近 3 个看过的场景保留解码字节，更早的由 `core/retention.ts` 释放，切回去时重新读。新增持有大缓冲的地方要跟着这条规则走。
- 显示参数存在 `FileEntry.display` 上，按文件各记一份；`Panel` 改的是当前文件的那一份，A/B 对照里 B 跟随 A 的设置（差异视图必须只体现数据差异）。
- 对照有三种：并排、差异（B 用 `mix-blend-mode: difference` 叠在 A 上）、闪烁（CSS 动画切 B 的透明度）。叠加时 B 的 `Viewer` 传 `chrome={false}` 并禁掉指针事件，交互只走 A。
- 磁盘上的文件变了：宿主发 `changed`，webview 丢掉对应条目的 `loaded` 并把 `version` 加一；读取走 `withVersion()` 拼出的 URL，避免浏览器缓存回旧字节。读取回填用 `patchReading()` 校验版本，防止慢读把旧数据写回去。
- PNG 导出在 webview 里渲染（`renderPng` 用离屏 canvas 按原分辨率重画），只把 base64 交给宿主写盘。这是唯一走 postMessage 的图像数据，且是用户主动导出。
- `engine/renderer.ts` 的两趟渲染：第一趟把原始字节解码成线性 RGB，第二趟做显示变换（曝光、gamma、伪彩、过曝标记）。只有改变图像本身参数的改动才需要重跑第一趟。
- `ui/Panel.tsx` 是检查面板，参数最多；`ui/Viewer.tsx` 负责缩放、平移、像素读数。
- 界面文案**不得硬编码**，一律进 `i18n.ts`；`core/` 与 `engine/` 只返回消息键（`{key, params}` 或 `AppError`）。

## 构建与开发

```bash
npm install
npm ci --prefix webview
npm run dev              # 同时 watch 宿主 + vite dev server
npm run build            # 宿主编译 + webview 构建
npm run typecheck        # 只查宿主
npm --prefix webview run typecheck   # 只查 webview
npm run lint
```

按 `F5` 启动 Extension Development Host，从 `examples/` 打开样图。

### 资产生成

- `node webview/scripts/make-icon.mjs` — 重新生成 `media/icon.png`（128×128，纯 Node 写出 PNG）
- `node webview/scripts/make-screenshot.mjs` — 用 Playwright 渲染构建产物，生成 `docs/screenshot.png`；需要 `CHROMIUM_PATH` 指向本机 Chromium

### 构建产物

- `out/` — 宿主 JS（`tsc` 输出，CommonJS）
- `dist/webview/` — webview 静态资源（`vite build`，`base: './'` 保证宿主注入的 `<base>` 下路径正确）

改动删除文件后若单测出现「找不到模块」，先 `rm -rf out` 再编译：`tsc` 不清除旧产物。

## 测试

| 层级 | 命令 | 覆盖 | 环境 |
| --- | --- | --- | --- |
| 单元 | `npm run test:unit` | `src/test/unit/` 下的纯逻辑 | Node，最快 |
| Webview 单元 | `npm run test:webview` | `webview/src/core/` 的纯函数：命名解析、行字节数、MIPI 位序、色阶、白平衡、缓存淘汰 | Vitest，毫秒级 |
| Webview E2E | `npm run test:e2e:webview` | 启动、文件序列、对比、语言、格式校验 | Playwright + 构建产物 |
| VS Code E2E | `npm run test:e2e:vscode` | 真实 VS Code 窗口中的自定义编辑器 | 需先 `npm run compile` |
| 集成 | `npm run test:integration` | 激活、命令、文档加载 | VS Code 测试宿主 |

`npm test` 串起编译、lint、两套单元测试和版本规则测试；E2E 需要真实浏览器或 VS Code，单独跑。

`webview/e2e/helpers/webview.js` 里的 `openWebview()` 模拟宿主：拦截 `.raw` 请求返回构造的字节，再发 `init` 消息。新增用例优先复用它。

## 发布

- publisher 为 `YoungHong1992`（Marketplace 身份，**不可更改**，改了等于新扩展）
- 仓库地址指向 `hongge-ai/raw-image-viewer`（GitHub 归属，与 publisher 无关）
- 打包：`npx vsce package`，`vsce:prepublish` 会先构建
- 自动发布：打 `v*` 标签触发 `.github/workflows/publish.yml`，需要仓库 Secret `VSCE_PAT`
- 版本规则：补丁位每次 +1，**满十进位到前一段**，绝不出现两位数字——`0.1.9 → 0.2.0`、`0.9.9 → 1.0.0`。规则在 `tools/release.js`，由 `tools/release.test.mjs` 保证
- 发一次：`npm run release`（本地提交+打标签）或 `npm run release:push`（并推送触发流水线）
- 详细流程见 `docs/RELEASE.md`

`.vscodeignore` 是**白名单**（先 `**` 全忽略，再逐个 `!` 放行）。新增运行时必需的文件必须在这里放行，否则不会进 vsix。

## 注意事项

- `examples/` 约 34 MB，含 16 MB 的 4K 样张；不要往这里继续加图。
- `examples/` 里的 Lena / Baboon / Peppers 是标准测试图，版权状态有争议，公开发布前建议替换。
- 扩展安装或更新后需要重载 VS Code 窗口才会生效，首次打开可能仍用旧编辑器：这是 VS Code 的扩展扫描缓存，不是代码问题。
- 旧版 `src/shared/imageProcessing.ts` 与 `utils.ts` 已删除，宿主不再做任何解码；解码全部在 webview 的 `core/`。
