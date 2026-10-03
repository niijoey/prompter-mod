import { atom, read, update } from 'claude-code'
import type { EngineInterface, ModelCompleteResult, Register } from 'claude-code'

import type { LookupRequest, LookupResult, Mode, View } from '../types'
import { briefText, resultMarkdown } from './format'
import { parseModelContent } from './parse'
import { RETRY_USER_MESSAGE, systemPromptFor, userPromptFor } from './prompts'

const PANE = 'prompter'
const TITLE = 'Prompter'

const IDLE: View = {
  mode: 'brief',
  status: 'idle',
  input: '',
  usage: '',
  domain: '',
  result: null,
  error: null,
  contextLine: '',
  round: 0,
}

const view = atom({ plugin: 'prompter', key: 'view' } as const, IDLE)

const MODES: { mode: Mode; label: string }[] = [
  { mode: 'name', label: 'Name it' },
  { mode: 'check', label: 'Check a term' },
  { mode: 'brief', label: 'Brief it' },
]

const COMMANDS: { name: string; mode: Mode; description: string }[] = [
  { name: 'yap', mode: 'brief', description: 'Talk through what you want and get a clean brief for Claude (Prompter)' },
  { name: 'name-it', mode: 'name', description: 'Describe something in plain words and get its exact term (Prompter)' },
  { name: 'check-term', mode: 'check', description: 'Check a term: "term" or "term | how you used it" (Prompter)' },
  { name: 'prompter', mode: 'brief', description: 'Open the Prompter pane; anything after it is a yap to brief' },
]

/** "term | how I used it" splits into the term and the usage sentence. */
export function splitCheck(text: string): { term: string; usage: string } {
  const at = text.indexOf('|')
  if (at === -1) return { term: text.trim(), usage: '' }
  return { term: text.slice(0, at).trim(), usage: text.slice(at + 1).trim() }
}

export function requestFor(mode: Mode, text: string, domain: string): LookupRequest {
  if (mode === 'name') return { mode, description: text, domain }
  if (mode === 'check') {
    const { term, usage } = splitCheck(text)
    return { mode, term, domain, usageSentence: usage }
  }
  return { mode, ramble: text }
}

function inputOf(request: LookupRequest): { input: string; usage: string; domain: string } {
  if (request.mode === 'name') return { input: request.description, usage: '', domain: request.domain }
  if (request.mode === 'check') return { input: request.term, usage: request.usageSentence, domain: request.domain }
  return { input: request.ramble, usage: '', domain: '' }
}

// Reads what the web app made you paste by hand: which repo this is, what
// state it is in, its instruction and manifest files, and what you and
// Claude were just talking about.

const MAX_FILE_CHARS = 6000
const MAX_TOTAL_CHARS = 40000
const MAX_MESSAGES = 10
const MAX_MESSAGE_CHARS = 800

const KEY_FILES = [
  'CLAUDE.md',
  'AGENTS.md',
  'README.md',
  'package.json',
  'pyproject.toml',
  'Cargo.toml',
  'go.mod',
  'Gemfile',
  'composer.json',
]

const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'out', '.venv', 'target'])

type GatheredContext = {
  text: string
  /** One plain line on what was read, for the pane. */
  line: string
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max)}\n[trimmed]`
}

async function git($: EngineInterface, root: string, args: string[]): Promise<string> {
  try {
    const out = await $.process.run(['git', ...args], { cwd: root, timeoutMs: 5000 })
    return out.exitCode === 0 ? out.stdout.trim() : ''
  } catch {
    return ''
  }
}

function joinPath(root: string, name: string): string {
  return root.endsWith('/') ? `${root}${name}` : `${root}/${name}`
}

async function gatherContext($: EngineInterface): Promise<GatheredContext> {
  const parts: string[] = []
  const read: string[] = []

  const root = await $.session.root()
  const repo = await $.session.repo().catch(() => null)
  const repoName = repo?.name ?? repo?.remote?.replace(/\.git$/, '').split(/[/:]/).slice(-2).join('/') ?? null
  const branch = await git($, root, ['rev-parse', '--abbrev-ref', 'HEAD'])

  parts.push(
    [
      `Working directory: ${root}`,
      repoName ? `Repository: ${repoName}` : null,
      branch ? `Branch: ${branch}` : null,
    ]
      .filter(Boolean)
      .join('\n'),
  )

  const status = await git($, root, ['status', '--short'])
  if (status) {
    const lines = status.split('\n')
    parts.push(`Uncommitted changes (${lines.length}):\n${lines.slice(0, 40).join('\n')}`)
  }

  const log = await git($, root, ['log', '--oneline', '-8'])
  if (log) parts.push(`Recent commits:\n${log}`)

  try {
    const entries = await $.fs.list(root)
    const names = entries
      .filter(entry => !SKIP_DIRS.has(entry.name))
      .map(entry => (entry.kind === 'dir' ? `${entry.name}/` : entry.name))
      .sort()
      .slice(0, 80)
    if (names.length) parts.push(`Top-level files:\n${names.join('\n')}`)
  } catch {
    // An unreadable root still leaves git and the conversation.
  }

  let budget = MAX_TOTAL_CHARS
  for (const name of KEY_FILES) {
    if (budget <= 0) break
    const path = joinPath(root, name)
    try {
      if (!(await $.fs.exists(path))) continue
      const text = clip((await $.fs.read(path)).trim(), Math.min(MAX_FILE_CHARS, budget))
      if (!text) continue
      budget -= text.length
      parts.push(`--- ${name} ---\n${text}`)
      read.push(name)
    } catch {
      // Too big or unreadable: skip it.
    }
  }

  let messageCount = 0
  try {
    const messages = (await $.session.messages()).filter(
      message => message.text.trim() || message.toolUses.length,
    )
    const recent = messages.slice(-MAX_MESSAGES)
    messageCount = recent.length
    if (recent.length) {
      const lines = recent.map(message => {
        const tools = message.toolUses.length
          ? ` [used: ${message.toolUses.map(use => use.tool).join(', ')}]`
          : ''
        return `${message.role === 'user' ? 'User' : 'Claude'}: ${clip(message.text.trim(), MAX_MESSAGE_CHARS)}${tools}`
      })
      parts.push(`Recent conversation in this session:\n${lines.join('\n\n')}`)
    }
  } catch {
    // No conversation yet.
  }

  const where = [repoName ?? root.split('/').pop() ?? root, branch ? `on ${branch}` : null]
    .filter(Boolean)
    .join(' ')
  const what = [
    read.length ? read.join(', ') : null,
    status ? 'git status' : null,
    messageCount ? `last ${messageCount} messages` : null,
  ].filter(Boolean)

  return {
    text: parts.join('\n\n'),
    line: `Context: ${where}${what.length ? ` · read ${what.join(', ')}` : ''}`,
  }
}

// Replaces the web app's lib/openrouter.ts: the same ask-then-retry-once
// flow, but through $.model.complete, which uses this session's own login.

function failure(result: Exclude<ModelCompleteResult, { isAnswered: true }>): string {
  if (result.reason === 'aborted') return 'The request was stopped before Claude answered.'
  if (result.reason === 'empty-reply') return 'Claude answered with nothing. Try again.'
  if (result.error === 'rate_limit') return 'You have hit your usage limit for now. Try again in a bit.'
  if (result.error === 'overloaded') return 'Claude is busy right now. Try again in a moment.'
  return `Claude could not answer (${result.error}${result.status ? `, ${result.status}` : ''}).`
}

async function lookup(
  $: EngineInterface,
  model: string,
  request: LookupRequest,
  projectContext: string,
): Promise<LookupResult> {
  const system = systemPromptFor(request)
  const prompt = userPromptFor(request, projectContext)
  const ask = { model, system, maxTokens: 4000, timeoutMs: 180_000 }

  const first = await $.model.complete({ ...ask, prompt })
  if (!first.isAnswered) throw new Error(failure(first))
  const parsed = parseModelContent(request.mode, first.text)
  if (parsed) return parsed

  const second = await $.model.complete({
    ...ask,
    prompt: `${prompt}\n\nYour previous reply was:\n${first.text}\n\n${RETRY_USER_MESSAGE}`,
  })
  if (!second.isAnswered) throw new Error(failure(second))
  const retried = parseModelContent(request.mode, second.text)
  if (retried) return retried

  throw new Error('Claude did not return a usable answer after a retry. Try again in a moment.')
}

// The newest run wins: an older one that finishes late does not draw over it.
let latest = 0

async function runLookup($: EngineInterface, model: string, request: LookupRequest): Promise<View> {
  const mine = ++latest
  await update($, view, (v): View => ({
    ...v,
    ...inputOf(request),
    mode: request.mode,
    status: 'working',
    error: null,
    round: v.round + 1,
  }))
  $.ui.status('Prompter: working on it…')
  try {
    const context = await gatherContext($)
    if (mine === latest) await update($, view, v => ({ ...v, contextLine: context.line }))
    const result = await lookup($, model, request, context.text)
    if (mine === latest) await update($, view, (v): View => ({ ...v, status: 'done', result }))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Something went wrong. Try again.'
    if (mine === latest) await update($, view, (v): View => ({ ...v, status: 'error', error: message }))
  } finally {
    if (mine === latest) $.ui.status(undefined)
  }
  return read($, view)
}

/**
 * True when the pane is on screen. Only the terminal and the desktop app draw
 * panes, and with nothing attached at all (a cloud session, `claude -p`) the
 * open still reports it was placed, so both have to hold.
 */
async function openPane($: EngineInterface): Promise<boolean> {
  try {
    const opened = await $.ui.open({ id: PANE, title: TITLE, focus: true, closeOnEscape: true })
    if (!opened.isPlaced) return false
    const screens = await $.session.surfaces()
    return screens.some(screen => screen === 'terminal' || screen === 'desktop')
  } catch {
    return false
  }
}

// With no pane to show it, the result goes in the chat, and Claude gets the
// brief as a hidden note so "go ahead" stands in for the Send button.
function chatReply(done: View): { text: string; context?: string[] } {
  if (done.status === 'error' || !done.result) return { text: `Prompter: ${done.error ?? 'something went wrong.'}` }
  const brief = briefText(done.result)
  if (!brief) return { text: resultMarkdown(done.result) }
  return {
    text: `${resultMarkdown(done.result)}\n\nSay "go ahead" and Claude will work from this brief, or copy it.`,
    context: [`The person ran Prompter. If they ask you to go ahead, work from this brief:\n\n${brief}`],
  }
}

export const register: Register = (on, options) => {
  const model = typeof options.model === 'string' && options.model ? options.model : 'sonnet'

  on('session.start', async ($, e, next) => {
    for (const command of COMMANDS) {
      await $.command.register({ name: command.name, description: command.description })
    }
    return next(e)
  })

  for (const command of COMMANDS) {
    on('command.run', { command: command.name }, async ($, e) => {
      const text = e.args.trim()
      if (!text) {
        await update($, view, v => ({ ...v, mode: command.mode }))
        if (!(await openPane($))) {
          return { text: 'Prompter has no pane here, so it answers in the chat. Type /yap, /name-it or /check-term followed by your words.' }
        }
        return { text: 'Prompter is open. Type in its box, or use /yap followed by your words.' }
      }

      const hasPane = await openPane($)
      const done = await runLookup($, model, requestFor(command.mode, text, ''))
      if (!hasPane) return chatReply(done)
      if (done.status === 'error') return { text: `Prompter: ${done.error ?? 'something went wrong.'}` }
      return { text: 'Prompter: your result is ready in the Prompter pane.' }
    })
  }

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const kit = $.ui.resolve(e)
    const { Box, Text, Button, Markdown } = kit
    const Input = 'Input' in kit ? kit.Input : null
    const v = await read($, view)
    const result = v.result && v.result.mode === v.mode ? v.result : null
    const brief = briefText(result)
    const isWorking = v.status === 'working'
    const hasNotes = v.mode === 'brief' && v.input.trim() !== '' && !isWorking

    const field =
      v.mode === 'name'
        ? { label: 'Describe it: ', placeholder: 'the thing where the page looks done but the data is still arriving' }
        : v.mode === 'check'
          ? { label: 'Term: ', placeholder: 'hydration | after login, hydrate the session from localStorage' }
          : hasNotes
            ? { label: 'Add more: ', placeholder: 'keep talking, Enter re-cleans everything' }
            : { label: 'Yap: ', placeholder: 'talk it through, filler and all; Enter cleans it up' }

    const submit = (value: string) => {
      const text = value.trim()
      if (!text) return
      const combined = v.mode === 'brief' && hasNotes ? `${v.input.trim()}\n\n${text}` : text
      void runLookup($, model, requestFor(v.mode, combined, v.domain))
    }

    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1} flexWrap="wrap">
          {MODES.map(tab => (
            <Button
              key={`mode-${tab.mode}`}
              label={tab.label}
              variant={tab.mode === v.mode ? 'primary' : 'secondary'}
              onPress={() => update($, view, current => ({ ...current, mode: tab.mode }))}
            />
          ))}
        </Box>

        {v.contextLine ? <Text dimColor wrap="truncate-end">{v.contextLine}</Text> : null}

        {isWorking ? (
          <Text color="yellow">Working on it… reading the repo and asking Claude.</Text>
        ) : Input ? (
          <Input
            key={`ask-${v.mode}-${v.round}`}
            label={field.label}
            placeholder={field.placeholder}
            submitLabel={v.mode === 'brief' ? 'clean it up' : 'look it up'}
            autoFocus
            onSubmit={submit}
          />
        ) : (
          <Text dimColor>Type /yap, /name-it or /check-term followed by your words.</Text>
        )}

        {v.status === 'error' && v.error ? <Text color="red">{v.error}</Text> : null}

        {hasNotes && !result ? <Text dimColor>Notes so far: {v.input}</Text> : null}

        {result ? <Markdown key="result" text={resultMarkdown(result)} /> : null}

        {result?.mode === 'brief' && result.data.clarifyingQuestion ? (
          <Box flexDirection="column">
            <Text bold>{result.data.clarifyingQuestion.question}</Text>
            <Box flexDirection="row" gap={1} flexWrap="wrap">
              {result.data.clarifyingQuestion.candidates.map((answer, index) => (
                <Button
                  key={`clarify-${index}`}
                  label={answer}
                  onPress={() => {
                    void runLookup($, model, { mode: 'brief', ramble: `${v.input.trim()}\n\nClarified: ${answer}` })
                  }}
                />
              ))}
            </Box>
          </Box>
        ) : null}

        {result?.mode === 'brief' && result.data.mappings.length ? (
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            <Text dimColor>Look closer at:</Text>
            {result.data.mappings.slice(0, 4).map((mapping, index) => (
              <Button
                key={`map-${index}`}
                label={mapping.term}
                dimColor
                onPress={() => {
                  void runLookup($, model, { mode: 'check', term: mapping.term, domain: '', usageSentence: '' })
                }}
              />
            ))}
          </Box>
        ) : null}

        {result?.mode === 'name' && result.data.alternateReadings.length ? (
          <Box flexDirection="row" gap={1} flexWrap="wrap">
            <Text dimColor>Did you mean it as:</Text>
            {result.data.alternateReadings.map((reading, index) => (
              <Button
                key={`alt-${index}`}
                label={`${reading.field} (${reading.term})`}
                dimColor
                onPress={() => {
                  void runLookup($, model, { mode: 'name', description: v.input, domain: reading.field })
                }}
              />
            ))}
          </Box>
        ) : null}

        <Box flexDirection="row" gap={1} flexWrap="wrap">
          {brief ? (
            <Button
              key="send"
              label="Send to Claude"
              variant="primary"
              onPress={async () => {
                await $.ui.close({ id: PANE })
                await $.prompt.submit({ text: brief, asUser: true })
              }}
            />
          ) : null}
          {brief ? (
            <Button
              key="fill"
              label="Put in prompt box"
              onPress={async () => {
                await $.ui.close({ id: PANE })
                const filled = await $.prompt.fill({ text: brief })
                $.ui.toast(filled.isFilled ? 'Brief is in your prompt box. Edit it, then press Enter.' : 'Could not reach the prompt box. Use Copy instead.')
              }}
            />
          ) : null}
          {brief || result?.mode === 'check' ? (
            <Button
              key="copy"
              label={brief ? 'Copy brief' : 'Copy term'}
              onPress={async press => {
                const text = brief ?? (result?.mode === 'check' ? result.data.canonical : '')
                const copied = await $.ui.copy({ text, surface: press.surface })
                $.ui.toast(copied.isCopied ? 'Copied.' : 'Could not copy here.')
              }}
            />
          ) : null}
          {v.input || result ? (
            <Button
              key="reset"
              label="Start over"
              dimColor
              onPress={() =>
                update($, view, current => ({ ...IDLE, mode: current.mode, round: current.round + 1 }))
              }
            />
          ) : null}
          <Button key="close" label="Close" role="dismiss" dimColor onPress={() => $.ui.close({ id: PANE })} />
        </Box>
      </Box>
    )
  })
}
