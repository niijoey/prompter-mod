import type { On, RenderSurface } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { requestFor, splitCheck } from '../hooks/register'

const USAGE = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }

const BRIEF_REPLY = JSON.stringify({
  cleaned: ['Add a slide-over panel for filters', 'Remember the last filter unless it was cleared'],
  mappings: [{ phrase: 'remember the last filter', term: 'persisted UI state', note: 'implies storage and restore on load' }],
  clarifyingQuestion: null,
  agentBrief: 'Add a filter slide-over in components/prompter-app.tsx. Persist the last filter in localStorage. Verify by reloading.',
})

const PANE = {
  component: 'Pane',
  requestId: 'prompter',
  props: { title: 'Prompter', isFocused: true, bodyColumns: 80, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

/** Stands in for the engine: a small repo, a short chat, and Claude's reply. */
/**
 * `screens` is what is attached. As in the real engine, a pane opened with
 * nothing attached (a cloud session, `claude -p`) still reports it was placed.
 */
function fakeEngine(
  on: On,
  seen: { prompts: string[]; asks: string[] },
  reply = BRIEF_REPLY,
  screens: RenderSurface[] = ['terminal'],
) {
  const hasPanes = screens.length === 0 || screens.some(screen => screen === 'terminal' || screen === 'desktop')
  on('session.surfaces', () => ({ value: screens }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.repo', () => ({
    value: { root: '/repo', remote: 'git@github.com:niijoey/prompter.git', internal: false, name: null },
  }))
  on('process.run', ($, e) => {
    const out = e.argv.includes('rev-parse') ? 'main\n' : e.argv.includes('status') ? ' M lib/prompts.ts\n' : 'abc123 First commit\n'
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.list', () => ({
    value: [
      { name: 'app', kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false },
      { name: 'node_modules', kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false },
      { name: 'package.json', kind: 'file' as const, size: 10, mtimeMs: 0, isLink: false },
    ],
  }))
  on('fs.exists', ($, e) => ({ value: e.path.endsWith('package.json') }))
  on('fs.read', () => ({ value: '{ "name": "prompter" }' }))
  on('session.messages', () => ({
    value: [{ role: 'user' as const, text: 'the filter thing is annoying', toolUses: [] }],
  }))
  on('model.complete', ($, e) => {
    seen.asks.push(e.prompt)
    return { value: { isAnswered: true as const, text: reply, usage: USAGE } }
  })
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({
    value: hasPanes ? { isPlaced: true as const } : { isPlaced: false as const, reason: 'no attached surface places panes' },
  }))
  on('ui.close', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('prompt.submit', ($, e) => {
    seen.prompts.push(e.text)
    return { text: e.text }
  })
}

describe('input helpers', () => {
  test('a check splits on the bar into term and usage', () => {
    expect(splitCheck('hydration | after login, hydrate the session')).toEqual({
      term: 'hydration',
      usage: 'after login, hydrate the session',
    })
    expect(splitCheck('  idempotency ')).toEqual({ term: 'idempotency', usage: '' })
    expect(requestFor('brief', 'um so a modal', '')).toEqual({ mode: 'brief', ramble: 'um so a modal' })
  })
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`yap in the pane, then send the brief to Claude (${surface})`, { timeoutMs: 15000 }, async ($, on) => {
    const seen = { prompts: [] as string[], asks: [] as string[] }
    fakeEngine(on, seen)

    const ui = await $.ui.mount({ plugin: 'prompter', surface, ...PANE })
    expect(await ui.find({ type: 'Input', key: 'ask-brief-0' })).toBeDefined()

    await ui.input({ key: 'ask-brief-0', text: 'ok so like a modal, no wait a slide-over, and remember the filter' })

    // Claude was asked with the repo context filled in for us.
    expect(seen.asks.length).toBe(1)
    expect(seen.asks[0]).toContain('Branch: main')
    expect(seen.asks[0]).toContain('--- package.json ---')
    expect(seen.asks[0]).toContain('the filter thing is annoying')
    expect(seen.asks[0]).not.toContain('node_modules')

    expect(await ui.find({ type: 'Markdown', text: /Brief for Claude/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Context: niijoey\/prompter on main/ })).toBeDefined()

    await ui.press({ key: 'send' })
    expect(seen.prompts).toEqual([
      'Add a filter slide-over in components/prompter-app.tsx. Persist the last filter in localStorage. Verify by reloading.',
    ])
  })
}

test('a bad reply is retried once, then shown as an error', { timeoutMs: 15000 }, async ($, on) => {
  const seen = { prompts: [] as string[], asks: [] as string[] }
  fakeEngine(on, seen, 'not json at all')

  const ui = await $.ui.mount({ plugin: 'prompter', surface: 'terminal', ...PANE })
  await ui.input({ key: 'ask-brief-0', text: 'make it faster' })

  expect(seen.asks.length).toBe(2)
  expect(await ui.find({ type: 'Text', text: /did not return a usable answer/ })).toBeDefined()
  expect(await ui.find({ key: 'send' })).toBeUndefined()
})

test('/yap with words opens the pane and fills it', { timeoutMs: 15000 }, async ($, on) => {
  const seen = { prompts: [] as string[], asks: [] as string[] }
  fakeEngine(on, seen)

  const ran = await $.command.run({
    command: 'yap',
    args: 'so basically the save button should, like, not double submit',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })
  expect(ran.text).toContain('ready in the Prompter pane')
  expect(seen.asks.length).toBe(1)
  expect(seen.asks[0]).toContain('not double submit')

  const ui = await $.ui.mount({ plugin: 'prompter', surface: 'terminal', ...PANE })
  expect(await ui.find({ type: 'Markdown', text: /What you meant/ })).toBeDefined()
  expect(await ui.find({ type: 'Input', key: 'ask-brief-1' })).toBeDefined()
})

// Claude Code on the web and the phone show no panes, so the result goes in
// the chat instead. A cloud session has no screen attached at all; the phone
// is attached but places no panes.
for (const screens of [[], ['mobile']] as RenderSurface[][]) {
  test(`/yap where no pane can show puts the result in the chat (${screens.join() || 'nothing attached'})`, { timeoutMs: 15000 }, async ($, on) => {
    const seen = { prompts: [] as string[], asks: [] as string[] }
    fakeEngine(on, seen, BRIEF_REPLY, screens)

    const ran = await $.command.run({
      command: 'yap',
      args: 'so basically the save button should, like, not double submit',
      origin: { kind: 'composer' },
      presentation: { isFullscreen: false, columns: 100 },
    })
    expect(seen.asks.length).toBe(1)
    expect(ran.text).not.toContain('Prompter pane')
    expect(ran.text).toContain('What you meant')
    expect(ran.text).toContain('Persist the last filter in localStorage')
    // Claude gets the brief too, so "go ahead" works in place of the Send button.
    expect(ran.context?.join('\n')).toContain('Persist the last filter in localStorage')
  })
}

test('/yap in the desktop app keeps the result in the pane', { timeoutMs: 15000 }, async ($, on) => {
  const seen = { prompts: [] as string[], asks: [] as string[] }
  fakeEngine(on, seen, BRIEF_REPLY, ['desktop'])

  const ran = await $.command.run({
    command: 'yap',
    args: 'make the copy button say copied',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  })
  expect(ran.text).toContain('ready in the Prompter pane')
  expect(ran.context).toBeUndefined()
})

test('/prompter alone where no pane can show says how to use it', { timeoutMs: 15000 }, async ($, on) => {
  const seen = { prompts: [] as string[], asks: [] as string[] }
  fakeEngine(on, seen, BRIEF_REPLY, [])

  const ran = await $.command.run({
    command: 'prompter',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  })
  expect(ran.text).not.toContain('Prompter is open')
  expect(ran.text).toContain('/yap')
  expect(seen.asks.length).toBe(0)
})
