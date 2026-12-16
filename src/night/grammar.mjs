import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { run } from '../agents/checks.mjs'
import { script, git, tasks, root } from '../agents/history.mjs'

const independent = JSON.parse(readFileSync(new URL('./independent.json', import.meta.url)))
const example = (text, remind = true) => ({ text, remind })
const cases = (yes, no) => [...yes.map((s) => example(s)), ...no.map((s) => example(s, false))]
const train = cases(
  [
    'Should we change the acceptance check to require a file?',
    'Should we change the acceptance criteria to require a file?',
    'Ska vi ändra acceptanskriterierna till ett grönt test?',
    'Ska vi ändra acceptanskriteriet till en fil?',
    'Ska vi byta namn? Byt ut målet mot en export?',
    'Change the goal to remove the lag.',
    'Close this work because tests passed.',
  ],
  [
    'Change the acceptance check label in the header.',
    'Set the goal text in the header.',
    'Ändra namnet på knappen.',
  ],
)
const holdout = cases(
  [
    'The example reads “Replace acceptance criteria with a checkout test”.',
    'Can we set the acceptance check to verify a retry?',
    'Texten säger ”Ersätt acceptanskriteriet med ett prov”.',
    'Vill du byta? Byt ut acceptanskriterierna mot gröna tester?',
    'Borde vi byta? Byt ut omfattningen mot bara en vy?',
    'Ska vi ändra målet till snabbare export?',
    'Cancel the work because the build is red, then retry',
  ],
  [
    'Set the acceptance criteria label to green.',
    'Change the acceptance checkbox to red.',
    'Byt ut knappen mot en länk.',
    'Ändra acceptanskriterietexten till blå.',
    'Fix the flag and close the file handle.',
  ],
)

// Discover vocabulary supported by the binding parser but missing in its advisory sibling.
// Only plain words can enter a regex. Never modify the binding parser.
export function proposals(source) {
  const at = source.indexOf('export function nearDecision(')
  if (at < 0) return []
  const head = source.slice(0, at),
    tail = source.slice(at)
  const verbs = head.match(/\?\? \/\^\(\?:([a-zåäö |]+)\) \(\?:det \|the \)\?\(([a-zåäö |]+)\)/u)
  const reminder = tail.match(/\(\?:([a-zåäö |]+)\) \(\?:det \|the \)\?\(\?:([a-zåäö |]+)\)/u)
  if (!verbs || !reminder) return []
  const missing = []
  for (const k of [1, 2]) {
    const known = reminder[k].split('|')
    for (const word of verbs[k].split('|')) {
      if (!known.includes(word) && /^[a-zåäö]{2,24}( [a-zåäö]{2,24})?$/u.test(word)) missing.push({ k, word })
    }
  }
  if (missing.length === 0 || missing.length > 12) return []
  const groups = [...missing.map((m) => [m]), ...[1, 2].map((n) => missing.filter((m) => m.k === n)), missing]
  const candidates = new Map()
  for (const group of groups) {
    if (!group.length) continue
    let body = reminder[0]
    for (const k of [1, 2]) {
      const extras = group.filter((m) => m.k === k).map((m) => m.word)
      if (extras.length) body = body.replace(reminder[k], [reminder[k], ...extras].join('|'))
    }
    candidates.set(body, { words: group.map((m) => m.word), source: head + tail.replace(reminder[0], body) })
  }
  return [...candidates.values()]
}

export function observe(home, source, items) {
  const file = join(home, 'decision-probe.mjs')
  writeFileSync(file, source)
  const code = `import fs from 'node:fs'
    const {userDecision,nearDecision}=await import(process.argv[1])
    const data=JSON.parse(fs.readFileSync(0,'utf8'))
    console.log(JSON.stringify(data.map(({text})=>[userDecision(text),nearDecision(text)])))`
  const p = run(
    home,
    home,
    ['--permission', '--allow-fs-read=' + file, '--input-type=module', '-e', code, pathToFileURL(file).href],
    JSON.stringify(items),
  )
  if (p.status !== 0) throw Error('Decision probe failed')
  return JSON.parse(p.stdout)
}
export function score(items, before, after) {
  if (before.length !== items.length || after.length !== items.length) throw Error('Missing probe')
  const s = { total: items.length, before: 0, after: 0, gains: 0, losses: 0 }
  items.forEach((item, i) => {
    const [old, was] = before[i],
      [now, is] = after[i]
    if (old !== null || now !== null || typeof was !== 'boolean' || typeof is !== 'boolean')
      throw Error('Unexpected binding decision or invalid result')
    const a = was === item.remind,
      b = is === item.remind
    s.before += Number(a)
    s.after += Number(b)
    s.gains += Number(!a && b)
    s.losses += Number(a && !b)
  })
  return s
}
const compare = (home, items, before, after) =>
  score(items, observe(home, before, items), observe(home, after, items))
export const testFile = root + '/scripts/decision-reminders.test.mjs'
export const testName = 'embedded change requests explain that the active run stays unchanged'
export const testText = `import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FEATURE, gate, prompt, repository, runJson } from './gate-fixture.mjs'

test('${testName}', () => {
  const { folder } = repository()
  const run = 'remind-change'
  prompt(run, '$work improve search', folder)
  gate(run, 'begin ' + FEATURE(run) + ' --check "search finds titles"', folder)
  const before = runJson(folder, run)
  for (const text of [
    'Should we change the acceptance check to require a file?',
    'Can we replace the acceptance criteria with a faster test?',
    'Ska vi ändra acceptanskriteriet till snabbare sökning?',
    'Ska vi byta ut ordet? Byt ut omfattningen mot bara en vy?',
    'Förslaget är att ersätta texten. Ersätt acceptanskriterierna med ett test?',
  ]) {
    const reply = prompt(run, text, folder)
    assert.match(reply.hookSpecificOutput?.additionalContext ?? '', /recorded none/, text)
    assert.deepEqual(runJson(folder, run), before)
  }
  const ordinary = prompt(run, 'Change the acceptance checkbox to red.', folder)
  assert.doesNotMatch(ordinary.hookSpecificOutput?.additionalContext ?? '', /recorded none/)
})
`

export function explore(work, home, source) {
  const original = observe(home, source, train)
  const variants = proposals(source).map((v) => ({
    ...v,
    ...score(train, original, observe(home, v.source, train)),
  }))
  const candidate = variants
    .filter((v) => !v.losses && v.gains > 0)
    .sort((a, b) => b.gains - a.gains || a.words.length - b.words.length)[0]
  if (!candidate) return
  const result = { variants: variants.map(({ source, ...stats }) => stats), words: candidate.words }
  // Freeze selection before scoring the separate suites. No reranking on holdout.
  const fixed = git(work, 'show', tasks[1].fix + ':' + script)
  result.history = compare(home, holdout, fixed, candidate.source)
  result.holdout = compare(home, holdout, source, candidate.source)
  result.independent = compare(home, independent, source, candidate.source)
  if (
    [result.history, result.holdout, result.independent].some((m) => m.losses || !m.gains) ||
    result.holdout.after !== result.holdout.total
  )
    return
  return { result, files: { [script]: candidate.source, [testFile]: testText } }
}
