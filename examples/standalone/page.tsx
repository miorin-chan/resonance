import { memo } from 'react'
import { createRoot } from 'react-dom/client'
import Markdown from 'react-markdown'
import rehypeKatex from 'rehype-katex'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import 'katex/dist/katex.min.css'
import { createTranslator } from '@miorin/resonance/core'
import { ResonanceCanvas, type MarkdownTextProps } from '@miorin/resonance/react'
import { httpApi } from './api.js'

/**
 * `react-markdown` leaves out HTML by itself, so a note cannot bring its own script or style.
 * A picture from another server becomes its description, because asking for it would tell that server what is in its address.
 */
const MarkdownText = memo(({ text }: MarkdownTextProps) => (
  <Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]} components={{ img: ({ alt }) => alt }}>
    {text}
  </Markdown>
))

// Each of these stays the same object, however often the canvas is drawn.
const api = httpApi('/api')
const t = createTranslator(navigator.language)
const primitives = { MarkdownText }

createRoot(document.getElementById('root')!).render(<ResonanceCanvas api={api} t={t} primitives={primitives} />)
