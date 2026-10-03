import type { LookupResult } from '../types'

// Turns a result into the Markdown the pane draws (Markdown takes at most
// 10000 characters) and the text the "send" buttons hand Claude.

const MARKDOWN_LIMIT = 9800

function clip(text: string): string {
  return text.length <= MARKDOWN_LIMIT ? text : `${text.slice(0, MARKDOWN_LIMIT)}\n\n…`
}

export function resultMarkdown(result: LookupResult): string {
  if (result.mode === 'name') {
    const d = result.data
    return clip(
      [
        `## ${d.term}`,
        d.plainExplanation,
        `**What the word brings with it.** ${d.conventions}`,
        `### Nearby words`,
        ...d.neighboringTerms.map(n => `- **${n.term}**: ${n.note}`),
        `### Easy to mix up with`,
        ...d.confusedWith.map(c => `- **${c.term}**: ${c.difference}`),
        `### Brief for Claude`,
        d.agentBrief,
        `**How to check it.** ${d.verify}`,
      ].join('\n\n'),
    )
  }

  if (result.mode === 'check') {
    const d = result.data
    const verdict = d.usageVerdict
      ? `### Your sentence\n\n${d.usageVerdict.correct ? 'Used right.' : 'Not quite.'} ${d.usageVerdict.note}${
          d.usageVerdict.suggestedTerm ? `\n\nTry **${d.usageVerdict.suggestedTerm}** instead.` : ''
        }`
      : null
    return clip(
      [
        `## ${d.canonical}`,
        d.plainExplanation,
        `**Exact meaning.** ${d.definition}`,
        `**What the word brings with it.** ${d.conventions}`,
        `**Common slip.** People say it for "${d.commonMisuse.misuse}" when they usually mean ${d.commonMisuse.usuallyMeans}.`,
        verdict,
        `### Nearby words`,
        ...d.neighboringTerms.map(n => `- **${n.term}**: ${n.note}`),
        `**Example.** ${d.exampleSentence}`,
      ]
        .filter((line): line is string => Boolean(line))
        .join('\n\n'),
    )
  }

  const d = result.data
  return clip(
    [
      `### What you meant`,
      ...d.cleaned.map(line => `- ${line}`),
      d.mappings.length ? `### Better words` : null,
      ...d.mappings.map(m => `- "${m.phrase}" → **${m.term}**: ${m.note}`),
      `### Brief for Claude`,
      d.agentBrief,
    ]
      .filter((line): line is string => Boolean(line))
      .join('\n\n'),
  )
}

/** What "Send to Claude" and "Put in prompt box" hand over; null when there is no brief. */
export function briefText(result: LookupResult | null): string | null {
  if (!result) return null
  if (result.mode === 'brief') return result.data.agentBrief
  if (result.mode === 'name') return `${result.data.agentBrief}\n\nVerify: ${result.data.verify}`
  return null
}
