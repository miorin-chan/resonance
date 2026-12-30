# 宿主指南

[English](hosting.md) | 中文

[README](../README.zh.md) 把画布放进页面。本指南说明在交给其他人使用之前，你的程序（宿主）还要决定什么：
谁能做什么，出错时人会读到什么，内容存在哪里，画布是什么样子，以及怎样部署。
[`examples/standalone`](../examples/standalone) 是按本指南写成的小宿主。

## 访问权限

引擎只按要求行事，不论给它的是哪个目录。
因此每个请求都要先由你的服务端判断，再交给引擎。

- **目录**：由服务端决定 `cwd`，绝不从请求里取。
  能打开一个目录的人，就能修改它的画布上的一切。
  画布区分人与模型，但不区分不同的人：人写下的内容一律标为「你」。
- **输入**：用 `@miorin/resonance/core` 的 `mutation`、`selection` 与 `id` 三个 Schema 检查收到的内容，
  不符合时返回 400。
  不要把 Schema 放进页面，它们会带上整个 Zod。
- **大小**：引擎看到文件之前，整个表单已经在内存里。
  请求明显大于 `MAX_FILES * BYTE_LIMIT`（两者都来自 `@miorin/resonance/core`）时，不读取内容，直接拒绝。
- **Markdown**：批注与文档可能来自任何人。
  你提供给画布的渲染组件必须去掉其中的 HTML，也要去掉其他服务器上的图片，因为加载图片会让那台服务器知道谁在阅读。
- **提及文件**：使用 `new Workbench({ fileMentions: true })` 时，
  经 `workbench.submit` 提交的文字可以用 `@path` 把服务端的文件放上画布。
  只有当每个能提交内容的人都有权读取服务端所能读到的全部文件时，才可以打开。

## 会话

会话是某个目录的画布的一个视图，同一时间只进行一次回应。

- 为每个人在每个目录里各准备一个 `id`，例如 `ada/papers`。
  两张画布共用一个 `id` 时，会显示、拒绝和停止彼此的回应。
- 页面重新加载后，`id` 保持不变。
  换了 `id`，就看不到也无法停止仍在进行的回应。
- 把 `id` 作为 `sessionId` 传给 `ResonanceCanvas`。
  人回到画布时会看到上次停留的位置，直到页面重新加载。
- 要在同一位置换一张画布，就给 `ResonanceCanvas` 换一个 `key`。
  除此之外，每次渲染时 `api`、`t` 与 `primitives` 都保持同一个对象。

## 错误与断线

- **引擎拒绝时**抛出 `WorkbenchError`。
  把它的 `code` 与 `params` 传给页面，在那里抛出带有这两项的错误，画布就会用读者的语言说明原因。
  `classifyWorkbenchError` 把这类错误与其他错误区分开，后者应当写入你的日志。
- **宿主自己拒绝时**，例如用户已经退出登录，同样需要一个 `code`，例如 `workbench-unavailable`。
  `watch` 结束而没有 `code` 时，画布认为连接中断，并自动重新订阅。
- **模型失败时**：如果 `respond` 抛出错误，人会原样读到它的 `message`，服务端不留日志。
  请自行记录这个错误，再抛出可以给人看的内容。
- **安静的事件流**：没有变化时，`watch` 什么也不发送。
  请让代理保持这样的连接，否则每次断开，人都会短暂看到连接中断的提示。
- **连接数**：画布打开期间，`watch` 一直占用一条连接。
  使用 HTTP/1.1 时，浏览器对同一服务端最多只开六条，因此在标签页里打开六张画布后，其他请求都无法送达。
  请使用 HTTP/2，也可以由服务端前面的代理提供。

## 存放

引擎把每张画布保存在所属目录的 `.resonance` 里：批注在 `workbench.json`，每份原件的副本在 `attachments`。
目录里原有的文件不会自动出现在画布上。

- `new Workbench({ dirName })` 换用 `.resonance` 以外的名字。
- `new Workbench({ blobs })` 把原件存到别处。`createDirectoryBlobStore(path)` 把所有画布的原件集中在一个文件夹，
  你自己的 `MaterialBlobStore` 可以把它们存在任何地方。
  请为它的读取设定时限，因为对画布的修改可能要等读取完成。
  这时，人可以把原件备份到批注旁边。
- `await workbench.close()` 结束全部事件流与回应，以及读取 PDF 的线程。

## 外观

画布沿用页面的 `color-scheme` 与字体。
没有另外设置时，字号为 14 像素。

- **颜色与外形**：在 CSS 里，或在画布的 `style` 里设置 `--resonance-*` 变量。
  [`theme.ts`](../src/react/theme.ts) 列出全部变量与默认值。
  如果取值引用你自己主题里的变量，就要在那些变量生效的元素上设置，例如画布的 `style`。
- **组件**：通过 `primitives` 换成你自己的按钮、提示与图标。
  批注与 Markdown 文档默认显示为纯文本，提供 `primitives.MarkdownText` 后才会排版；
  [`page.tsx`](../examples/standalone/page.tsx) 用 `react-markdown` 与 KaTeX 做到了这一点。
- **位置**：画布不能放在 shadow root 里，也不能放进与它的脚本不同的窗口或框架。
- **浏览器**：能正常显示画布的最早版本是 Chrome 123、Firefox 128 与 Safari 17.5。
  PDF 需要 2026 年 2 月或更新的浏览器，这是 PDF.js 的要求。

## 自己的输入框

画布自带输入框。要沿用你的程序已有的输入框，就让 `WorkbenchApi` 的 `input` 为 `{ kind: 'host', retry }`，
并用 `workbench.submit` 提交人发送的内容。

提交失败时，调用 `workbench.activity.setInputFailure(session.id, failure)`，
传入错误的 `code` 与 `params`，或一段 `message`。
画布会显示它，并在人点「重试」时调用 `retry`；传入 `null` 则清除。

输入框如果盖住画布下缘，用 `--resonance-inset-bottom` 说明盖住多高。

## 自己的模型循环

`summon` 适合只需要调用模型的程序。
如果你的程序已经在运行 Agent，就让其中一个来回应，并使用组成 `summon` 的各个部分：

- `@miorin/resonance/core` 的 `CO_READER_SYSTEM_PROMPT` 与 `buildSummonPrompt(record, selected)`，
  其中 `record` 来自 `workbench.store.read(cwd, signal)`；
- `workbench.tools`，它的 `execute` 接受 `WorkbenchToolCallContext`：会话、取消信号、模型能否看图，
  以及得到图片时和模型结束时要做的事；
- `workbench.activity`，也就是画布上显示的活动：Agent 开始时调用 `startRun`，思考时调用 `think`，
  结束时用 `settleRun` 说明结果。

## 部署

- **内容安全策略**：在 `script-src`、`worker-src` 与 `img-src` 里允许 `blob:`，
  因为 PDF.js 与原件都经你的 `WorkbenchApi` 到达页面。
- **打包后的服务端**：不要把本包打进产物（esbuild 里写作 `external: ['@miorin/resonance']`），
  并在服务运行的地方安装它，因为它从自己的文件夹里读取 PDF.js、线程代码和一个原生模块。
  一定要打包时，产物须是 ES 模块（`format: 'esm'`），并把 `@miorin/resonance/node/pdf-worker` 作为单独的入口，
  打包成产物旁边的 `pdf-worker.js`，或用 `pdfWorkerUrl` 指明它的位置。
  原生模块 `@napi-rs/canvas` 不能打进产物，要与 `pdfjs-dist` 一起安装在服务运行的地方。
