# `@miorin/resonance` 设计

本文记录 `@miorin/resonance` 共享同构库的定位、分层边界、宿主适配契约与不变量。
具体产品交互体验与 DSH 会话集成要求见 `plugins/dsh-resonance/DESIGN.md`。

## 动机

共鸣模式的核心能力（批注有向无环图、不可变多版本演进、三档宽度与数学公式感知排版、PDF 子线程检索与页图渲染、
八语词条格式化以及二维空间阅读画布）约占 `dsh-resonance` 源码的 93%，与 DeepSeek Harness（DSH）宿主内部实现并无耦合。
将其拆分为独立的共享同构库后：

1. **脱离宿主版本线重钉**：DSH 升级只需维护极薄的宿主插件适配器，无需在 2.4 万行核心源码上同步切分支或重钉类型包。
2. **为独立 CLI 与 MCP 铺平边界**：存储、附件、PDF 引擎、八个协作工具与 React 画布均面向窄抽象接口，
   后续只需补上薄 HTTP/CLI 或 MCP 外壳即可脱离 DSH 独立运行。

## 三层同构子路径

本包以单一 ESM + 类型声明包的形式导出三层单向依赖子路径（`.` 默认重导出 `./core`）：

| 子路径 | 运行环境 | 职责与边界 |
| --- | --- | --- |
| `@miorin/resonance/core` | 全环境（零 Node / DOM / React） | 领域契约、错误分类、Zod Schema、双编号与 DAG 校验、不可变版本、内联拓扑、锚点与检索几何、自动避让排版、呼唤上下文与系统提示词、`@file` 扫描、通用纯工具流过滤器、八语词条与格式化函数。 |
| `@miorin/resonance/node`（含 `./node/pdf-worker`） | Node.js 22.18+ / 24+ | 原子串行 `WorkbenchStore`（默认 `.dsh/resonance`，支持自定义目录名）、`MaterialBlobStore` 接口与本地目录参考实现 `createDirectoryBlobStore`、工作区写时复制备份、引文偏移与 PDF 矩形定位、`PdfWorkerClient`、`readPdfAsset`、结构化 `ActivityTracker`、以及框架无关的 `createWorkbenchTools`。 |
| `@miorin/resonance/react` | 浏览器 / React 18–19 | `<ResonanceCanvas>`、多格式展开阅读器（PDF/Markdown/文本/图片）、浮空阅读工具条、批注节点与版本步进器、选区动作条、活动抽屉、样式生命周期与可插拔 `ResonancePrimitives`（内置零宿主依赖的默认原语实现）。 |

相机、手势、点阵与连线画布来自 `@miorin/spatial-canvas`；本包只提供回复连线的内容（`buildReplyEdges`）、
哪些元素保留滚轮、手指在哪些元素上不平移画布，以及卡片自己的手势。

## 宿主适配契约

- **二进制原件存储（`MaterialBlobStore`）**：隔离底层附件库实现。
  DSH 插件通过 `dshMaterialBlobStore(ctx.attachments)` 桥接全局附件库与工作区副本；
  独立 CLI/MCP 或测试可直接选用 `createDirectoryBlobStore(dir)`。
- **协作工具执行器（`createWorkbenchTools`）**：返回 8 个带 Zod Schema 与 Draft-7 JSON Schema 的 `WorkbenchToolSpec`，
  通过 `WorkbenchToolCallContext` 接收工作目录、取消信号、多模态识图探测、图像挂载回调与回合结束回调，
  同时适配 DSH `ToolRegistry` 与未来的 MCP 工具注册。
- **前端界面原语（`ResonancePrimitives`）**：画布组件通过 `useResonancePrimitives()` 获取 `Button`、`Tooltip`、
  `MarkdownText`、`ImageLightbox`、`FileTypeIcon`、`fileSizeText`、`StateDot`、`TextShimmer` 及 19 枚图标。
  独立环境开箱使用内置默认原语；DSH 插件传入 `@deepseek-ai/dsh-client-ui-primitives`，100% 保留原生观感与交互。

## 分发方式

- **DSH 插件消费方**：将本包列为 `devDependencies`（本地联调走 `link:../../packages/resonance`，
  发版前改钉精确版本），由插件的 esbuild 构建分别内联进 `client.js`（外部化 `react*`、
  `zod` 与 `@deepseek-ai/*`）以及单一共享 Host 模块 `lib/resonance.js` 与 `lib/pdf-worker.js`（外部化 `node:*`、
  `pdfjs-dist`、`unpdf`、`zod` 与 `@napi-rs/canvas`），
  确保不增加未发布运行时依赖且保持 `WorkbenchError` 与 PDF 资产缓存单例。
- **Node / CLI / MCP 消费方**：直接将本包作为运行时依赖导入 `dist/core/*`、`dist/node/*` 与 `dist/react/*`，
  `PdfWorkerClient` 默认解析同目录 `dist/node/pdf-worker.js`。

## 不变量

1. **零 DSH 依赖与零类型泄漏**：`package.json`、`src/`、`test/` 与 `dist/` 严禁出现 `@deepseek-ai/*` 引用；
   导出的 `.d.ts` 不得向消费方泄漏 `/// <reference types="node" />` 环境声明。
2. **PDF.js 按需懒加载**：`./react` 仅以 `import type` 引用 `pdfjs-dist`，绝不在浏览器主包静态打包 PDF.js 运行时。
3. **落盘兼容与不可变演进**：
   默认保持 `<workspace>/.dsh/resonance/workbench.json`（`version: 1`）格式与不可变多版本语义。
4. **八语同步**：`LABELS` 持续维护 `en`、`zh`、`ja`、`de`、`es`、`fr`、`pt`、
   `ru` 八语键名与 `{placeholder}` 占位符一致。

## 成功标准

| 场景 | 可观察结果 |
| --- | --- |
| 独立构建与类型隔离 | `npm run check` 全绿；扫描 `dist/` 零 `@deepseek-ai/` 字符串，`dist/core/**/*.d.ts` 与 `dist/react/**/*.d.ts` 零 Node 环境类型泄漏。 |
| 独立 Node 引擎与工具闭环 | 使用 `WorkbenchStore`、`createDirectoryBlobStore`、`PdfWorkerClient` 与 `createWorkbenchTools` 可在无 DSH 环境下完成 8 项模型工具、全文检索、PDF 大纲/引文定位与不可变版本演进。 |
| 独立与注入双态 React 画布 | `<ResonanceCanvas>` 既支持无参数默认原语渲染，也支持通过 `primitives` 完整替换为 DSH 原生原语，全部布局、样式、内联与 KaTeX 回归单测通过。 |
| DSH 薄插件无缝接入 | `plugins/dsh-resonance` 仅保留宿主/客户端胶水代码，构建产物 `client.js` 保持 `< 768 KiB` 且无重复英文词条泄漏，全部既有集成单测与工作区静态护栏通过。 |

用法与导出说明见[中文说明](README.zh.md)与 [English README](README.md)。
