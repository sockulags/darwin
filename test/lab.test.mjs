import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { compare, decision } from '../web/pairs.mjs'
import { simulate } from '../web/lab.mjs'
import { readSpec, evaluate } from '../src/engine.mjs'
import { prepare, collect, unblind } from '../src/blind.mjs'

const root = resolve(import.meta.dirname, '..')
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const demo = (name) => read(join(root, 'web/data', name + '.json'))
const spec = () => readSpec(join(root, 'examples/context/plan.json'))
function workspace(t) {
  const temp = mkdtempSync(join(tmpdir(), 'darwin suite '))
  t.after(() => rmSync(temp, { recursive: true, force: true, maxRetries: 3 }))
  return temp
}
test('historical observations, including variations and separate clock control', () => {
  const orig = demo('original'),
    patch = demo('patch')
  assert.deepEqual(compare(orig).totals, { win: 8, loss: 0, mixed: 1, fail: 1, ok: 50 })
  assert.deepEqual(compare(orig).allPass, [50, 58])
  assert.deepEqual(compare(patch).allPass, [52, 60])
  assert.equal(decision(orig).status, 'inconclusive')
  assert.equal(decision(patch).status, 'review')
  for (const [name, expected] of [
    ['seed-time.patch', patch.seedPatch],
    ['probes.fixture', orig.probe],
  ]) {
    assert.equal(
      createHash('sha256')
        .update(readFileSync(join(root, 'src', name)))
        .digest('hex'),
      expected,
    )
  }
  for (const mode of ['now', 'old']) {
    const cases = demo('clock')
      .filter((r) => r.mode === mode)
      .flatMap((r) => r.results)
    assert.equal(cases.length, 12)
    assert.equal(cases.filter((r) => r.status === 'pass').length, mode === 'now' ? 1 : 12)
  }
})
test('case identity survives reordered results', () => {
  const data = demo('original')
  const before = compare(data)
  data.runs.reverse()
  data.runs[1].results.reverse()
  assert.deepEqual(compare(data), before)
})
test('an intermittent new failure vetoes an overall gain', () => {
  const data = demo('patch')
  const t = compare(data).rows.find((t) => t.kind === 'ok')
  t.obs[1][1].status = 'fail'
  assert.equal(decision(data).totals.win, 8)
  assert.equal(decision(data).status, 'reject')
  assert.deepEqual(decision(data).regressions, [t.name])
})
test('invalid observations cannot inflate a score', () => {
  for (const edit of [
    (d) => d.runs.pop(),
    (d) => d.runs[2].results.pop(),
    (d) => (d.runs[0].results[0].status = 'skip'),
    (d) => (d.runs[0].results[0] = d.runs[0].results[1]),
    (d) => (d.runs[1].arm = 'A'),
    (d) => (d.runs[1].round = -1),
    (d) => (d.runs[1].results[1].ms = -20),
    (d) => d.runs.forEach((r) => r.results.pop()),
  ]) {
    const d = demo('context')
    edit(d)
    assert.throws(() => compare(d))
  }
})
test('the browser example and CLI use the same search path', () => {
  const plan = demo('plan')
  assert.deepEqual(plan, read(join(root, 'examples/context/plan.json')))
  const data = simulate(plan, 5, 2)
  assert.deepEqual(data.search.selected, { fold: true, pathWeight: 2 })
  assert.deepEqual(
    data.search.trials.map((t) => t.status),
    ['review', 'review', 'reject', 'review', 'reject'],
  )
  assert.deepEqual(
    data.search.trials.map((t) => t.observations),
    demo('context').search.trials.map((t) => t.observations),
  )
  assert.equal(simulate(plan, 1, 2).search.trials.length, 1)
  assert.equal(simulate(plan, 5, 4).decision.status, 'no-gain')
})
test('train only before final comparison, even if the holdout rejects the winner', () => {
  const plan = spec(),
    visits = []
  const result = evaluate(plan, 2, true, (s, item, settings) => {
    visits.push(item.split)
    const wins = (item.split === 'holdout') !== settings.fold
    return { name: item.name, file: s.suite, status: wins ? 'pass' : 'fail' }
  })
  assert.equal(result.decision.status, 'reject')
  assert.deepEqual(visits.slice(visits.indexOf('holdout')), Array(8).fill('holdout'))
  assert.throws(() => evaluate({ ...plan, cases: plan.cases.slice(0, 3) }, 2, true))
  assert.throws(() => evaluate(plan, 1, true))
})
test('driver results are evaluated in the parent and AB alternates with BA', () => {
  const result = evaluate(spec(), 2)
  assert.equal(result.runs.map((r) => r.arm).join(''), 'ABBA')
  assert.equal(result.decision.totals.win, 2)
  assert.equal(result.cases.length, 3)
})
test('bad drivers stop the measurement instead of counting as failed tasks', (t) => {
  const dir = workspace(t)
  const driver = join(dir, 'driver.mjs')
  writeFileSync(driver, 'console.log("not JSON")')
  assert.throws(() => evaluate({ ...spec(), driver }, 2), /invalid JSON/)
  writeFileSync(driver, 'process.exit(2)')
  assert.throws(() => evaluate({ ...spec(), driver }, 2), /Driver stopped/)
})
test('blind packets omit assignments, reject missing work and detect edits', (t) => {
  const dir = join(workspace(t), 'trial')
  prepare(join(root, 'examples/blind/study.json'), dir)
  const { keys } = read(join(dir, 'private.json'))
  assert.equal(keys.filter((k) => k.arm === 'A').length, 2)
  assert.throws(() => collect(dir))
  for (const key of keys) writeFileSync(join(dir, 'work', key.folder, 'answer.md'), 'A simple note')
  collect(dir)
  const packet = read(join(dir, 'review.json'))
  assert.equal(packet.answers.length, 4)
  for (const row of packet.answers) assert.deepEqual(Object.keys(row), ['id', 'text'])
  const scores = join(dir, 'scores.json')
  writeFileSync(scores, '{}')
  assert.throws(() => unblind(dir, scores))
  writeFileSync(
    scores,
    JSON.stringify(Object.fromEntries(packet.answers.map((a) => [a.id, [0, 1, 1, 0, 1]]))),
  )
  assert.equal(unblind(dir, scores).notes.length, 4)
  writeFileSync(join(dir, 'review.json'), '{}')
  assert.throws(() => unblind(dir, scores), /changed/)
})
test('the bundled reviews reconcile per exercise', () => {
  const totals = demo('blind').map((t) =>
    ['A', 'B'].map((arm) =>
      t.notes
        .filter((n) => n.arm === arm)
        .flatMap((n) => n.marks)
        .reduce((a, b) => a + b),
    ),
  )
  assert.deepEqual(totals, [
    [7, 8],
    [5, 10],
  ])
})
test('CLI validates an exported result and flags invalid input', () => {
  for (const [file, status] of [
    ['web/data/original.json', 0],
    ['package.json', 1],
  ]) {
    const child = spawnSync(process.execPath, ['darwin.mjs', 'inspect', file], { cwd: root })
    assert.equal(child.status, status)
  }
})
