import type {
  AlternateReading,
  BriefResult,
  CheckResult,
  ClarifyingQuestion,
  ConfusedTerm,
  LookupRequest,
  LookupResult,
  NameResult,
  NeighboringTerm,
  TermMapping,
  UsageVerdict,
} from "../types"

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value.trim() : null
}

function asStringArray(value: unknown, min: number, max: number): string[] | null {
  if (!Array.isArray(value)) return null
  const items = value
    .map((item) => asString(item))
    .filter((item): item is string => Boolean(item))
  if (items.length < min || items.length > max) return null
  return items
}

function asNeighboring(value: unknown): NeighboringTerm[] | null {
  if (!Array.isArray(value)) return null
  const items: NeighboringTerm[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    const term = asString(item.term)
    const note = asString(item.note)
    if (term && note) items.push({ term, note })
  }
  if (items.length < 1 || items.length > 8) return null
  return items
}

function asConfused(value: unknown): ConfusedTerm[] | null {
  if (!Array.isArray(value)) return null
  const items: ConfusedTerm[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    const term = asString(item.term)
    const difference = asString(item.difference)
    if (term && difference) items.push({ term, difference })
  }
  if (items.length < 1 || items.length > 5) return null
  return items
}

function asAlternates(value: unknown): AlternateReading[] {
  if (!Array.isArray(value)) return []
  const items: AlternateReading[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    const field = asString(item.field)
    const term = asString(item.term)
    const note = asString(item.note)
    if (field && term && note) items.push({ field, term, note })
    if (items.length === 3) break
  }
  return items
}

function asMappings(value: unknown): TermMapping[] | null {
  if (!Array.isArray(value)) return null
  const items: TermMapping[] = []
  for (const item of value) {
    if (!isRecord(item)) continue
    const phrase = asString(item.phrase)
    const term = asString(item.term)
    const note = asString(item.note)
    if (phrase && term && note) items.push({ phrase, term, note })
  }
  return items
}

function asClarifying(value: unknown): ClarifyingQuestion | null {
  if (value === null || value === undefined) return null
  if (!isRecord(value)) return null
  const question = asString(value.question)
  const candidates = asStringArray(value.candidates, 2, 4)
  if (!question || !candidates) return null
  return { question, candidates }
}

function asVerdict(value: unknown): UsageVerdict | null {
  if (value === null || value === undefined) return null
  if (!isRecord(value)) return null
  if (typeof value.correct !== "boolean") return null
  const note = asString(value.note)
  if (!note) return null
  const suggested =
    value.suggestedTerm === null || value.suggestedTerm === undefined
      ? null
      : asString(value.suggestedTerm)
  return { correct: value.correct, note, suggestedTerm: suggested }
}

function parseName(raw: unknown): NameResult | null {
  if (!isRecord(raw)) return null
  const term = asString(raw.term)
  const plainExplanation = asString(raw.plainExplanation)
  const conventions = asString(raw.conventions)
  const neighboringTerms = asNeighboring(raw.neighboringTerms)
  const confusedWith = asConfused(raw.confusedWith)
  const agentBrief = asString(raw.agentBrief)
  const verify = asString(raw.verify)
  if (
    !term ||
    !plainExplanation ||
    !conventions ||
    !neighboringTerms ||
    !confusedWith ||
    !agentBrief ||
    !verify
  ) {
    return null
  }
  return {
    term,
    plainExplanation,
    conventions,
    neighboringTerms,
    confusedWith,
    agentBrief,
    verify,
    alternateReadings: asAlternates(raw.alternateReadings),
  }
}

function parseCheck(raw: unknown): CheckResult | null {
  if (!isRecord(raw)) return null
  const canonical = asString(raw.canonical)
  const definition = asString(raw.definition)
  const plainExplanation = asString(raw.plainExplanation)
  const conventions = asString(raw.conventions)
  const neighboringTerms = asNeighboring(raw.neighboringTerms)
  const exampleSentence = asString(raw.exampleSentence)
  if (
    !canonical ||
    !definition ||
    !plainExplanation ||
    !conventions ||
    !neighboringTerms ||
    !exampleSentence ||
    !isRecord(raw.commonMisuse)
  ) {
    return null
  }
  const misuse = asString(raw.commonMisuse.misuse)
  const usuallyMeans = asString(raw.commonMisuse.usuallyMeans)
  if (!misuse || !usuallyMeans) return null
  return {
    canonical,
    definition,
    plainExplanation,
    conventions,
    commonMisuse: { misuse, usuallyMeans },
    usageVerdict: asVerdict(raw.usageVerdict),
    neighboringTerms,
    exampleSentence,
  }
}

function parseBrief(raw: unknown): BriefResult | null {
  if (!isRecord(raw)) return null
  const cleaned = asStringArray(raw.cleaned, 1, 40)
  const mappings = asMappings(raw.mappings)
  const agentBrief = asString(raw.agentBrief)
  if (!cleaned || !mappings || !agentBrief) return null
  return {
    cleaned,
    mappings,
    clarifyingQuestion: asClarifying(raw.clarifyingQuestion),
    agentBrief,
  }
}

export function extractJsonObject(text: string): unknown {
  const trimmed = text.trim()
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const candidate = fenced?.[1]?.trim() ?? trimmed
  const start = candidate.indexOf("{")
  const end = candidate.lastIndexOf("}")
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("No JSON object in model reply")
  }
  return JSON.parse(candidate.slice(start, end + 1)) as unknown
}

export function parseLookupResult(
  mode: LookupRequest["mode"],
  raw: unknown
): LookupResult | null {
  if (mode === "name") {
    const data = parseName(raw)
    return data ? { mode, data } : null
  }
  if (mode === "check") {
    const data = parseCheck(raw)
    return data ? { mode, data } : null
  }
  const data = parseBrief(raw)
  return data ? { mode, data } : null
}

export function parseModelContent(
  mode: LookupRequest["mode"],
  content: string
): LookupResult | null {
  try {
    const raw = extractJsonObject(content)
    return parseLookupResult(mode, raw)
  } catch {
    return null
  }
}
