// Import only the audited public master fields. Never ship the standalone
// page's scripts, cached artwork, account data or remote credentials.
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const source = process.argv[2]
if (!source) throw new Error('Expected a path to the audited 59.4 member lookup HTML')
const html = await readFile(source, 'utf8')
const json = html.match(/<script type="application\/json" id="data">([\s\S]+?)<\/script>/)?.[1]
assert(json, 'Missing member data')
const { cards, people, tags, series, duos, growth, limitGrowth, skillLevels, zh, en, centers } = JSON.parse(json)
assert.equal(cards.length, 4003)
assert.equal(new Set(cards.map(c => c.id)).size, cards.length)
assert.equal(new Set(cards.map(c => c.no)).size, cards.length)
assert.equal(cards.find(c => c.no === 3881)?.id, 3989)
assert.equal(duos.length, 177)
const tables = { cards, people, tags, series, duos, growth, limitGrowth, skillLevels, zh, en, centers }

// Keep each record on its own line for reviewable diffs without expanding every tuple.
function encode(value, depth = 0) {
  if (depth >= 2 || !value || typeof value !== 'object') return JSON.stringify(value)
  const rows = Object.entries(value).map(([key, row]) => {
    const prefix = Array.isArray(value) ? '' : JSON.stringify(key) + ':'
    return '  '.repeat(depth + 1) + prefix + encode(row, depth + 1)
  })
  const [start, end] = Array.isArray(value) ? '[]' : '{}'
  return start + '\n' + rows.join(',\n') + '\n' + '  '.repeat(depth) + end
}
const output = encode(tables) + '\n'
assert(!/data:image|https?:\/\/|<script/i.test(output))
await writeFile(new URL('../src/members/catalog-59.4.json', import.meta.url), output)
