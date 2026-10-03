import type { LookupRequest } from '../types'

// Ported from the Prompter web app's lib/prompts.ts. The model now runs
// through Claude Code's own login, and the "stack" field is replaced by the
// repo context the mod reads for itself.

const JSON_ONLY = `Reply with a single JSON object and nothing else.
No markdown fences. No preamble. No trailing commentary.
Do not wrap the JSON in backticks.`

const PLAIN_RULE = `plainExplanation must be 2–3 sentences in everyday words. One analogy is allowed. Do not use terms of art from any field — no jargon, no acronyms unless you immediately spell them out in ordinary words.`

const CLAUDE_CODE_NOTE = `The agentBrief will be pasted into Claude Code, a coding agent already working inside this repository with full access to its files. Use the project context to make the brief concrete: name the real files, folders, scripts and conventions it shows when they are relevant. Do not paste the project context into the brief, and do not tell the agent to "explore the codebase" in general terms.`

function nameSchema(): string {
  return `{
  "term": string,
  "plainExplanation": string,
  "conventions": string,
  "neighboringTerms": [{ "term": string, "note": string }],
  "confusedWith": [{ "term": string, "difference": string }],
  "agentBrief": string,
  "verify": string,
  "alternateReadings": [{ "field": string, "term": string, "note": string }]
}`
}

function checkSchema(): string {
  return `{
  "canonical": string,
  "definition": string,
  "plainExplanation": string,
  "conventions": string,
  "commonMisuse": { "misuse": string, "usuallyMeans": string },
  "usageVerdict": { "correct": boolean, "note": string, "suggestedTerm": string | null } | null,
  "neighboringTerms": [{ "term": string, "note": string }],
  "exampleSentence": string
}`
}

function briefSchema(): string {
  return `{
  "cleaned": string[],
  "mappings": [{ "phrase": string, "term": string, "note": string }],
  "clarifyingQuestion": { "question": string, "candidates": string[] } | null,
  "agentBrief": string
}`
}

export function systemPromptFor(request: LookupRequest): string {
  if (request.mode === 'name') {
    return `You are a terminology desk for people writing instructions to AI coding assistants.
Your job is to name a concept with the exact professional term a practitioner would use, because the precise term carries built-in expectations.

${JSON_ONLY}

Return JSON matching this shape exactly:
${nameSchema()}

Rules:
- term: the standard name a practitioner in the given domain would use.
- ${PLAIN_RULE}
- conventions: what expectations, defaults, and "of course it works this way" baggage the term carries. Be specific.
- neighboringTerms: 3–5 terms in the same family, each with a short note on how it sits next to the main term.
- confusedWith: 2–3 easily confused terms, each with a precise note on how it differs.
- agentBrief: a ready-to-paste brief for a coding agent. Use the correct term. Short imperative sentences. No filler.
- verify: one line on how to check the right thing got built.
- alternateReadings: if the domain is ambiguous or the description could mean something else in another field, include up to 3 alternate readings. Each needs the other field, the term they would use, and a short note. If the domain is clear, return an empty array.
- ${CLAUDE_CODE_NOTE}

Domain given: treat it as the primary reading, but still flag true ambiguity. When no domain is given, infer it from the project context.`
  }

  if (request.mode === 'check') {
    return `You are a terminology desk for people writing instructions to AI coding assistants.
Your job is to check whether a term is the right one, in the right form, used the way a practitioner would use it.

${JSON_ONLY}

Return JSON matching this shape exactly:
${checkSchema()}

Rules:
- canonical: the correct/canonical form of the term (spelling, hyphenation, expansion).
- definition: a precise practitioner definition.
- ${PLAIN_RULE}
- conventions: what expectations the term carries.
- commonMisuse: the single most common misuse, and what people usually mean instead.
- usageVerdict: if a usage sentence was provided, judge whether it was used correctly. If it was not, set suggestedTerm to the term they actually needed. If no usage sentence was provided, set usageVerdict to null.
- neighboringTerms: 3–5 terms in the same family, each with a short note.
- exampleSentence: one sentence using the term the way a practitioner would write it, about this project when the project context makes that natural.`
  }

  return `You are a terminology desk for people writing instructions to AI coding assistants.
Your job is to turn rambling, talked-through descriptions into a clean brief that uses the right professional terms.

${JSON_ONLY}

Return JSON matching this shape exactly:
${briefSchema()}

Rules:
- cleaned: what they actually meant, after dropping filler, repeats, and reversed decisions. Keep only final decisions. One decision per string. Short.
- mappings: map plain phrases they used to the proper professional term. Each note should say what that term buys them (the conventions it imports).
- clarifyingQuestion: include this object ONLY if something is too vague to act on. Then give a short question and 2–4 candidate answers. Otherwise null. Do not invent vagueness.
- agentBrief: ready-to-run instructions for a coding agent. Short imperatives in build order. End with how to verify it is done right. Use the mapped professional terms.
- The project context includes the recent conversation in this session, so words like "this", "that bug" or "the thing we just did" may point at it. Resolve them from there.
- Use the project context only to make the agent brief concrete; do not let it drown the user's decisions.
- ${CLAUDE_CODE_NOTE}`
}

export function userPromptFor(request: LookupRequest, projectContext: string): string {
  const project = projectContext.trim()
    ? `Project context:\n${projectContext.trim()}`
    : 'Project context: (none could be read)'

  if (request.mode === 'name') {
    return [
      `Domain / field: ${request.domain.trim() || '(not specified — infer from the project context, and include alternateReadings)'}`,
      project,
      `Concept, in the user's own words:`,
      request.description.trim(),
    ].join('\n\n')
  }

  if (request.mode === 'check') {
    const usage = request.usageSentence.trim()
    return [
      `Term: ${request.term.trim()}`,
      `Domain / field: ${request.domain.trim() || '(not specified)'}`,
      project,
      usage ? `Usage sentence:\n${usage}` : 'Usage sentence: (none given — set usageVerdict to null)',
    ].join('\n\n')
  }

  return [project, `Rambling description to clean up:`, request.ramble.trim()].join('\n\n')
}

export const RETRY_USER_MESSAGE =
  'Your previous reply was not valid JSON matching the required shape. Reply again with ONLY the JSON object. No markdown fences, no commentary.'
