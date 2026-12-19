/** Built-in English → Burmese dictionary (data derived from the MIT-licensed Ornagai V2 dictionary). */

export type DictionarySense = [pos: string, definition: string]
export type DictionaryData = Record<string, DictionarySense[]>

export interface DictionaryMatch {
  /** The dictionary headword that matched (may differ from the tapped word, e.g. "plan" for "planned"). */
  matched: string
  senses: DictionarySense[]
}

let dictionaryPromise: Promise<DictionaryData> | null = null

/** Lazy-load the bundled dictionary JSON once (≈2.9 MB, precached by the service worker). */
export function loadDictionary(): Promise<DictionaryData> {
  if (!dictionaryPromise) {
    dictionaryPromise = fetch(`${import.meta.env.BASE_URL}dictionary/en-my.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`Dictionary request failed (${response.status})`)
        return response.json() as Promise<DictionaryData>
      })
      .catch((error: unknown) => {
        dictionaryPromise = null
        throw error
      })
  }
  return dictionaryPromise
}

/** Common irregular inflections → base form. */
const IRREGULAR: Record<string, string> = {
  went: 'go', gone: 'go', was: 'be', were: 'be', been: 'be', am: 'be', is: 'be', are: 'be',
  had: 'have', has: 'have', did: 'do', done: 'do', said: 'say', made: 'make', took: 'take',
  taken: 'take', came: 'come', saw: 'see', seen: 'see', knew: 'know', known: 'know',
  thought: 'think', found: 'find', gave: 'give', given: 'give', left: 'leave', felt: 'feel',
  brought: 'bring', began: 'begin', begun: 'begin', kept: 'keep', held: 'hold', wrote: 'write',
  written: 'write', stood: 'stand', heard: 'hear', meant: 'mean', met: 'meet', ran: 'run',
  paid: 'pay', sat: 'sit', spoke: 'speak', spoken: 'speak', led: 'lead', grew: 'grow',
  grown: 'grow', lost: 'lose', fell: 'fall', fallen: 'fall', sent: 'send', built: 'build',
  understood: 'understand', drew: 'draw', drawn: 'draw', broke: 'break', broken: 'break',
  spent: 'spend', rose: 'rise', risen: 'rise', drove: 'drive', driven: 'drive', bought: 'buy',
  wore: 'wear', worn: 'wear', chose: 'choose', chosen: 'choose', sought: 'seek', threw: 'throw',
  thrown: 'throw', caught: 'catch', dealt: 'deal', won: 'win', forgot: 'forget',
  forgotten: 'forget', laid: 'lay', fled: 'flee', struck: 'strike', hung: 'hang', hid: 'hide',
  hidden: 'hide', bore: 'bear', borne: 'bear', beaten: 'beat', ate: 'eat', eaten: 'eat',
  drank: 'drink', drunk: 'drink', sang: 'sing', sung: 'sing', swam: 'swim', swum: 'swim',
  rang: 'ring', rung: 'ring', children: 'child', men: 'man', women: 'woman', people: 'person',
  feet: 'foot', teeth: 'tooth', mice: 'mouse', lives: 'life', wives: 'wife', knives: 'knife',
  leaves: 'leaf', halves: 'half', selves: 'self', better: 'good', best: 'good', worse: 'bad',
  worst: 'bad', further: 'far', farther: 'far',
}

export function normalizeWord(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^['-]+|['-]+$/g, '')
}

/**
 * Candidate headwords for a tapped word: the word itself first, then irregular forms,
 * common spelling variants (harbor→harbour, realize→realise) and suffix rules.
 */
export function wordCandidates(rawWord: string): string[] {
  const base = normalizeWord(rawWord)
  const list: string[] = []
  const add = (value: string) => {
    if (value.length > 1 && value !== base && !list.includes(value)) list.push(value)
  }

  const possessiveStripped = base.endsWith("'s") ? base.slice(0, -2) : base
  if (possessiveStripped !== base) add(possessiveStripped)
  const core = possessiveStripped

  const irregular = IRREGULAR[core]
  if (irregular) add(irregular)

  // spelling variants
  if (/our$/.test(core)) add(`${core.slice(0, -3)}or`)
  if (/or$/.test(core)) add(`${core.slice(0, -2)}our`)
  if (/ise$/.test(core)) add(`${core.slice(0, -3)}ize`)
  if (/ize$/.test(core)) add(`${core.slice(0, -3)}ise`)

  // plurals / third person
  if (/ies$/.test(core)) add(`${core.slice(0, -3)}y`)
  if (/ves$/.test(core)) add(`${core.slice(0, -3)}f`)
  if (/es$/.test(core)) add(core.slice(0, -2))
  if (/s$/.test(core)) add(core.slice(0, -1))

  // past tense
  if (/ied$/.test(core)) add(`${core.slice(0, -3)}y`)
  if (/ed$/.test(core)) {
    add(core.slice(0, -2))
    add(core.slice(0, -1))
    if (/([bcdfghjklmnpqrstvwxz])\1ed$/.test(core)) add(core.slice(0, -3))
  }

  // -ing
  if (/ying$/.test(core)) add(`${core.slice(0, -4)}ie`)
  if (/ing$/.test(core)) {
    add(core.slice(0, -3))
    add(`${core.slice(0, -3)}e`)
    if (/([bcdfghjklmnpqrstvwxz])\1ing$/.test(core)) add(core.slice(0, -4))
  }

  // adverbs / comparatives
  if (/ily$/.test(core)) add(`${core.slice(0, -3)}y`)
  if (/ly$/.test(core)) add(core.slice(0, -2))
  if (/ier$/.test(core)) add(`${core.slice(0, -3)}y`)
  if (/iest$/.test(core)) add(`${core.slice(0, -4)}y`)
  if (/er$/.test(core)) {
    add(core.slice(0, -2))
    add(core.slice(0, -1))
  }
  if (/est$/.test(core)) {
    add(core.slice(0, -3))
    add(core.slice(0, -2))
  }

  return [core, ...list]
}

/** Synchronous lookup in an already-loaded dictionary (exact word, then inflection fallbacks). */
export function lookupWord(rawWord: string, dictionary: DictionaryData): DictionaryMatch | null {
  for (const candidate of wordCandidates(rawWord)) {
    const senses = dictionary[candidate]
    if (senses && senses.length > 0) return { matched: candidate, senses }
  }
  return null
}
