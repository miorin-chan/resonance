# @miorin/resonance

[English](README.md) | 中文

人和语言模型在这张画布上一起阅读。
人把 PDF、Markdown、文本和图片放上去，标出段落，把批注连成一张图；需要时呼唤模型，模型就在画布上回应，
留下自己的标记与批注。

本包提供画布（React）和它背后的引擎（Node.js）。
你的程序是**宿主**：决定谁能打开哪个目录，在页面与服务端之间传递调用，并与模型对话。
[`examples/standalone`](examples/standalone) 是自带页面的宿主，
[共鸣模式](https://github.com/miorin-chan/dsh-resonance)是 DeepSeek Harness 里的宿主。

## 先试一试

示例需要 Node.js 22.18+ 或 24.11+、pnpm，以及本仓库的一份副本：

```sh
git clone https://github.com/miorin-chan/resonance && cd resonance
pnpm install --frozen-lockfile
node examples/standalone/server.mts ~/papers
```

画布一开始是空的，把论文拖进去即可。
画布上的全部内容保存在 `~/papers/.resonance`，目录里的其他文件保持原样。
示例由一段脚本代替模型回应，因此不需要密钥。

## 用进你的程序

```sh
npm install @miorin/resonance react react-dom
```

**在服务端**，一个 `Workbench` 保管任意多个目录的画布。
它在内存里给修改排序，因此不要用第二个 `Workbench` 打开同一个目录，无论在同一进程还是其他进程里。
**会话**是某个目录的画布的一个视图，有自己的模型活动。

```ts
import { Workbench } from '@miorin/resonance/node'

const workbench = new Workbench()
const session = { id: 'ada/papers', cwd: '/home/ada/papers' }
```

**在页面里**，`ResonanceCanvas` 显示画布并填满容器，容器需要有确定的高度。
画布通过 `WorkbenchApi` 联系服务端，这个对象由你按自己的传输方式编写。

```tsx
import { createTranslator } from '@miorin/resonance/core'
import { ResonanceCanvas } from '@miorin/resonance/react'

const t = createTranslator(navigator.language)

<div style={{ height: '100dvh' }}>
  <ResonanceCanvas api={api} t={t} />
</div>
```

**两端之间**，`WorkbenchApi` 的每个方法各有一个对应的调用。
`cwd` 由服务端根据请求者决定，绝不从请求里取。

| 页面 | 服务端 |
| --- | --- |
| `watch(signal)` | `workbench.watch(session, signal)`，每个打开的页面一条事件流 |
| `input.submit({ id, text, files })` | `workbench.submit(cwd, { id, text, files }, signal)` |
| `mutate(operation)` | `workbench.mutate(cwd, mutation.parse(operation), signal)` |
| `readMaterial(id, signal)` | `workbench.readMaterial(cwd, id, signal)` |
| `replaceMaterial(id, file)` | `workbench.replaceMaterial(cwd, id, file, signal)` |
| `readPdfAsset(kind, name, signal)` | `readPdfAsset(kind, name, signal)`，页面第一次需要 PDF.js 时由它提供 |
| `summon(selected)` | `workbench.summon(session, selection.parse(selected), responder, signal)` |
| `stop()` | `workbench.stop(session.id)` |

示例通过 HTTP 完成这些调用，几个短文件可以直接复制：服务端的 [`handler.mts`](examples/standalone/handler.mts)、
使用 Node 自带服务器时还需要的 [`node-http.mts`](examples/standalone/node-http.mts)，
以及页面的 [`api.ts`](examples/standalone/api.ts)。

**模型一侧**，`summon` 交给 `Responder` 一段系统提示词、一段包含所选批注的提示词，以及八个用来读原件和写画布的工具。
`Responder` 运行常规的工具调用循环。
模型用工具 `finish_response` 结束回应；如果没有调用它就停下，画布会说明这次回应失败。

```ts
import type { Responder } from '@miorin/resonance/node'

const responder: Responder = {
  images: true, // 模型能否看图
  async respond({ system, prompt, tools, signal, think }) {
    const messages = [userMessage(prompt)]
    while (!signal.aborted) {
      const reply = await callModel({ system, messages, tools, signal, onThinking: think })
      if (reply.reachedLimit) return 'max-tokens'
      if (reply.toolCalls.length === 0) return
      messages.push(reply.message)
      for (const { callId, name, input } of reply.toolCalls) {
        const tool = tools.find((candidate) => candidate.name === name)
        const answer = tool ? await tool.execute(input) : { text: 'No such tool.', isError: true, images: [] }
        messages.push(toolMessage(callId, answer))
      }
    }
  },
}
```

`callModel`、`userMessage` 与 `toolMessage` 代表你所用模型的客户端。
每个工具带有 `name`、`description` 与 `parameters`，其中 `parameters` 是输入的 JSON Schema。

交给其他人使用之前，请阅读[宿主指南](docs/hosting.zh.md)。
它说明访问权限、会话、错误、存放、主题与组件、自己的输入框，以及部署。

## 入口

| 导入路径 | 运行环境 | 内容 |
| --- | --- | --- |
| `@miorin/resonance/core`（也是 `@miorin/resonance`） | 任意环境 | 类型、Schema、错误、提示词与八种语言的文案 |
| `@miorin/resonance/node` | Node.js 22.18+ 或 24.11+ | `Workbench`、原件存放、模型工具与 PDF.js 资源 |
| `@miorin/resonance/react` | 浏览器，React 18.3+ 或 19 | `ResonanceCanvas`、主题与可替换的组件 |

画布与引擎的规则见 [DESIGN.md](DESIGN.md)。

## 开发

```sh
pnpm install --frozen-lockfile
pnpm run check
```
