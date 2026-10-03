export type Mode = 'name' | 'check' | 'brief'

export type NeighboringTerm = { term: string; note: string }
export type ConfusedTerm = { term: string; difference: string }
export type AlternateReading = { field: string; term: string; note: string }

export type NameResult = {
  term: string
  plainExplanation: string
  conventions: string
  neighboringTerms: NeighboringTerm[]
  confusedWith: ConfusedTerm[]
  agentBrief: string
  verify: string
  alternateReadings: AlternateReading[]
}

export type UsageVerdict = { correct: boolean; note: string; suggestedTerm: string | null }

export type CheckResult = {
  canonical: string
  definition: string
  plainExplanation: string
  conventions: string
  commonMisuse: { misuse: string; usuallyMeans: string }
  usageVerdict: UsageVerdict | null
  neighboringTerms: NeighboringTerm[]
  exampleSentence: string
}

export type TermMapping = { phrase: string; term: string; note: string }
export type ClarifyingQuestion = { question: string; candidates: string[] }

export type BriefResult = {
  cleaned: string[]
  mappings: TermMapping[]
  clarifyingQuestion: ClarifyingQuestion | null
  agentBrief: string
}

export type LookupResult =
  | { mode: 'name'; data: NameResult }
  | { mode: 'check'; data: CheckResult }
  | { mode: 'brief'; data: BriefResult }

export type LookupRequest =
  | { mode: 'name'; description: string; domain: string }
  | { mode: 'check'; term: string; domain: string; usageSentence: string }
  | { mode: 'brief'; ramble: string }

/** Everything the pane draws from. */
export type View = {
  mode: Mode
  status: 'idle' | 'working' | 'done' | 'error'
  /** The ramble so far (brief), the concept (name) or the term (check). */
  input: string
  usage: string
  domain: string
  result: LookupResult | null
  error: string | null
  /** One line on what repo context was read, shown dim in the pane. */
  contextLine: string
  /** Counts runs, so the pane's text field starts empty after each one. */
  round: number
}

declare module 'claude-code' {
  interface PluginState {
    prompter: { view: View }
  }
}
