# @miorin/resonance

[English](README.md) | 中文

面向空间共读场景的同构共享库，提供不可变多版本批注 DAG 模型、自动避让排版与几何引擎、
Node.js 工作区存储与 PDF/工具内核、八语词条及可插拔原语的 React 空间画布。

定位、分层契约与不变量见 [DESIGN.md](DESIGN.md)。

## 子路径导出

- `@miorin/resonance` / `@miorin/resonance/core`：纯 TypeScript 领域契约、Zod Schema、DAG 与不可变版本演进、
  内联拓扑、自动排布与几何计算、呼唤上下文与共读提示词、纯工具流过滤器、八语 `LABELS` 与格式化函数。
- `@miorin/resonance/node`：`WorkbenchStore`、`MaterialBlobStore` 与 `createDirectoryBlobStore`、工作区备份工具、
  文本/PDF 引文锚点解析、`readPdfAsset`、`PdfWorkerClient`、`ActivityTracker` 以及框架无关的 `createWorkbenchTools`。
- `@miorin/resonance/node/pdf-worker`：持久化 PDF 处理工作线程入口。
- `@miorin/resonance/react`：`<ResonanceCanvas>`、多格式阅读器、批注节点、连线层、活动抽屉、
  样式生命周期与可插拔 `ResonancePrimitives`（内置独立默认原语）。

## 开发与校验

```sh
pnpm install --frozen-lockfile
npm run check
npm pack --dry-run --json
```
