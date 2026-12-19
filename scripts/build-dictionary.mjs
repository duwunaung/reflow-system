#!/usr/bin/env node
/**
 * Builds public/dictionary/en-my.json from the Ornagai V2 English–Myanmar dictionary.
 *
 * Source dump: https://github.com/saturngod/ornagai-V2 → sample-database/dictionary2.sql.zip
 *              (MIT licence © 2010 Htain Lin Shwe — see public/dictionary/LICENSE.txt)
 *
 * The dump stores definitions in the legacy Zawgyi encoding, so each definition is converted
 * to Unicode Myanmar script (with rabbit-node) and trimmed to short glosses for the popover.
 *
 * Usage:
 *   npm install
 *   node scripts/build-dictionary.mjs path/to/dictionary2.sql.zip
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync, strFromU8 } from 'fflate'
import rabbit from 'rabbit-node'

const { zg2uni } = rabbit
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUTPUT = path.join(ROOT, 'public', 'dictionary', 'en-my.json')
const MAX_SENSES = 3
const MAX_DEF_CHARS = 170
const MAX_WORD_CHARS = 28

/** Ornagai part-of-speech codes → short tags shown in the popover. */
function mapPos(raw) {
  const s = (raw || '').trim()
  if (!s) return ''
  if (/^idm/i.test(s)) return 'idiom'
  if (/^phrv/i.test(s)) return 'phr. v.'
  if (/^adj/i.test(s) || /^pred adj/i.test(s)) return 'adj'
  if (/^adv/i.test(s)) return 'adv'
  if (/^(vt|vi|v\b|v\[)/i.test(s) || s === 'vt,vi' || s === 'vi,vt') return 'v'
  if (/^n/i.test(s) || s === 'pl') return 'n'
  if (/^abbr/i.test(s)) return 'abbr'
  if (/^(indef )?pron/i.test(s)) return 'pron'
  if (/^prep/i.test(s)) return 'prep'
  if (/^conj/i.test(s)) return 'conj'
  if (/^(interj|int)$/i.test(s)) return 'interj'
  if (/^suff/i.test(s)) return 'suffix'
  if (/^pref/i.test(s)) return 'prefix'
  if (/^det/i.test(s)) return 'det'
  if (/^art$/i.test(s)) return 'art'
  if (/^modal/i.test(s)) return 'modal'
  return ''
}

/** Zawgyi → Unicode, strip stray markup, tidy spacing, clamp to MAX_DEF_CHARS. */
function cleanDef(raw) {
  let text = zg2uni(raw || '')
  // strip HTML-ish leftovers and odd control chars
  text = text.replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' ')
  // fix stray spaces around Myanmar combining marks left by the Zawgyi conversion
  text = text
    .replace(/(\u103A)\s+(\u1039)/g, '$1$2')
    .replace(/\s+(?=[\u102B-\u103E])/g, '')
    .replace(/(\u1039)\s+/g, '$1')
  text = text.replace(/\s+/g, ' ').trim()
  text = text.replace(/^[\s.,;:]+/, '').replace(/[\s]+$/, '')
  if (text.length > MAX_DEF_CHARS) {
    let cut = text.slice(0, MAX_DEF_CHARS)
    cut = cut.slice(0, Math.max(cut.lastIndexOf('။') + 1, cut.lastIndexOf(' ') + 1)) || cut
    text = cut.trim() + '…'
  }
  return text
}

/** Parses one MySQL tuple starting at `s[start] === '('` into its string/number fields. */
function parseTuple(s, start) {
  let i = start + 1
  let cur = ''
  let inString = false
  const fields = []
  while (i < s.length) {
    const c = s[i]
    if (inString) {
      if (c === '\\') {
        cur += s[i + 1] ?? ''
        i += 2
        continue
      }
      if (c === "'") {
        inString = false
        i += 1
        continue
      }
      cur += c
      i += 1
      continue
    }
    if (c === "'") {
      inString = true
      cur = ''
      i += 1
      continue
    }
    if (c === ',') {
      fields.push(cur)
      cur = ''
      i += 1
      continue
    }
    if (c === ')') {
      fields.push(cur)
      return { fields, end: i + 1 }
    }
    if (c !== ' ' && c !== '\n' && c !== '\r') cur += c
    i += 1
  }
  return { fields, end: i }
}

/** Walks every `INSERT INTO dblist VALUES(...)` row: (id, Word, state, def, approve, usr_id). */
function* readRows(sql) {
  const marker = 'INSERT INTO `dblist` VALUES'
  let pos = 0
  while (pos < sql.length) {
    const k = sql.indexOf(marker, pos)
    if (k < 0) break
    const start = sql.indexOf('(', k + marker.length - 1)
    if (start < 0) break
    const { fields, end } = parseTuple(sql, start)
    pos = end
    if (fields.length >= 4) yield { word: fields[1], state: fields[2], definition: fields[3] }
  }
}

function build(sql) {
  const table = new Map()
  let kept = 0
  let skippedKeys = 0

  for (const row of readRows(sql)) {
    const word = String(row.word || '').trim().toLowerCase()
    if (!/^[a-z][a-z'-]*$/.test(word) || word.length > MAX_WORD_CHARS) {
      skippedKeys += 1
      continue
    }
    const def = cleanDef(row.definition)
    if (!def || def.length < 2) continue
    const pos = mapPos(row.state)
    let senses = table.get(word)
    if (!senses) {
      senses = []
      table.set(word, senses)
    }
    if (senses.length >= 8) continue
    if (senses.some((entry) => entry.d === def)) continue
    // base-form entries (state "n", "v", "adj"…) come before inflected rows ("v[pt]", "n[pl]"…)
    const rank = /[[(]/.test(String(row.state || '')) ? 1 : 0
    senses.push({ p: pos, d: def, rank })
    kept += 1
  }

  const sorted = {}
  for (const key of Array.from(table.keys()).sort()) {
    const senses = table.get(key)
    senses.sort((a, b) => a.rank - b.rank)
    sorted[key] = senses.slice(0, MAX_SENSES).map((entry) => [entry.p, entry.d])
  }
  return { sorted, words: table.size, kept, skippedKeys }
}

const input = process.argv[2]
if (!input) {
  console.error('Usage: node scripts/build-dictionary.mjs path/to/dictionary2.sql.zip')
  process.exit(1)
}

const zip = new Uint8Array(fs.readFileSync(input))
const entries = unzipSync(zip)
const sqlName = Object.keys(entries).find((name) => name.endsWith('.sql'))
if (!sqlName) {
  console.error('No .sql file found inside', input)
  process.exit(1)
}
const sql = strFromU8(entries[sqlName])
const { sorted, words, kept, skippedKeys } = build(sql)

fs.mkdirSync(path.dirname(OUTPUT), { recursive: true })
const json = JSON.stringify(sorted)
fs.writeFileSync(OUTPUT, json, 'utf8')
console.log(
  `dictionary built → ${path.relative(ROOT, OUTPUT)}`,
  { words, senses: kept, skippedKeys, bytes: Buffer.byteLength(json, 'utf8') },
)
