import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { digest, git } from '../src/agents/history.mjs'
import { capture, researchIdeas } from '../src/night/learn.mjs'
import { enqueue, ideas, brief } from '../src/discovery/signals.mjs'
import { learnFailure, queueIdeas } from '../src/discovery/memory.mjs'
import {
  Abstain,
  Pause,
  applyEdits,
  build,
  design,
  evidence,
  materials,
  pin,
  plan,
  review,
  transport,
  validateDesign,
  writable,
} from '../src/discovery/protocol.mjs'
import { training, compare, discover } from '../src/discovery/trial.mjs'
import { isolate, suite } from '../src/discovery/runner.mjs'
import { repeatExperiment } from '../src/discovery/repeat.mjs'
const folder = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'open research-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const files = new Map([
  ['cli/new.mjs', 'export const spacing = 0'],
  ['docs-site/guide/display.md', 'Display rules'],
  ['plugins/core/balance.mjs', 'Balance controls.'],
])
const idea = {
  title: 'Preserve spacing',
  hypothesis: 'Changing padding will preserve alignment',
  falsifier: 'Two elements stay overlapped',
  files: ['cli/new.mjs'],
}
const cases = [
  { name: 'Readable small view', set: 'train', expected: 4 },
  { name: 'Wide legends fit', set: 'holdout', expected: 8 },
  { name: 'Existing colors', set: 'control', expected: true },
]
const experiment = {
  method: 'Run with both widths and compare',
  cases,
  probe: "import {spacing} from './cli/new.mjs'; console.log(JSON.stringify([spacing,2*spacing,true]))",
}
const edits = [{ path: 'cli/new.mjs', before: 'spacing = 0', after: 'spacing = 4' }]
test('unknown user corrections rank public files locally and never expose the original terms or identifiers', (t) => {
  const dir = folder(t)
  const prompt = 'Kunde inte se spacing i interntkundcase'
  for (const session_id of ['private-run', 'private-run', 'second-run'])
    capture(dir, { prompt, session_id, hook_event_name: 'BeforeAgent' })
  const rows = ideas(dir)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].count, 2)
  const input = evidence(dir, rows[0], files)
  assert.equal(input.matches[0].path, 'cli/new.mjs')
  assert.doesNotMatch(JSON.stringify(input), /interntkundcase|private-run|second-run|[a-f0-9]{32}/)
  assert.doesNotMatch(readFileSync(join(dir, 'ideas.jsonl'), 'utf8'), /interntkundcase|private-run|spacing/)
  assert.equal(evidence(dir, rows[0], new Map([['manual.md', 'unrelated']])), null)
})
test('only explicit shareable ideas and owner directives supply text, run logs remain local', (t) => {
  const dir = folder(t)
  const body = '/darwin New typography in navigation'
  const msg = { id: 3, body, user: { login: 'sockulags' } }
  const log = join(dir, 'log')
  writeFileSync(
    log,
    JSON.stringify({
      kind: 'run',
      id: 's',
      reason: 'I meant spacing on privateproduct',
      decisionRevision: 1,
    }),
  )
  enqueue(dir, 'A different starting point')
  const rows = researchIdeas(
    dir,
    [
      msg,
      msg,
      { ...msg, id: 4, body: body + ' bad', user: { login: 'other' } },
      { ...msg, body: 'private text' },
    ],
    log,
  )
  assert.deepEqual(
    rows.map((r) => r.source),
    ['idea', 'github', 'log'],
  )
  assert(!JSON.stringify(rows).includes('privateproduct'))
  for (const value of [
    'short',
    'Several\nlines of text',
    'key=12345678',
    'Name at some@example.org',
    'See https://company.local',
  ])
    assert.throws(() => brief(value))
})
test('unseen hypotheses are usable across the repository with no experiment registry', async (t) => {
  for (const path of files.keys()) {
    const p = await plan(async () => ({ ...idea, files: [path] }), { files: [...files.keys()] }, files)
    const source = files.get(path)
    const changed = applyEdits([{ path, before: source, after: source + ' updated' }], materials(p, files))
    assert.equal(changed[path], source + ' updated')
  }
  await assert.rejects(plan(async () => ({ ...idea, files: ['missing'] }), {}, files))
})
test('blind builder only sees training evidence, reviewer can veto a perfect score', async () => {
  const questions = [],
    answers = [
      idea,
      experiment,
      { edits },
      { accept: false, reason: 'The measurement does not capture user experience' },
    ]
  const next = transport({
    providers: ['codex', 'claude', 'gemini'],
    call: async (id, q) => {
      questions.push([id, q])
      return JSON.stringify(answers.shift())
    },
    update: () => {},
  })
  const c = materials(await plan(next, {}, files), files)
  const d = await design(next, c)
  const a = [0, 0, true],
    b = [4, 8, true]
  const patch = await build(next, c, training(d.cases, a, a))
  assert.equal(patch['cli/new.mjs'], 'export const spacing = 4')
  assert.doesNotMatch(questions[2][1], /Wide legends|Existing colors|2\*spacing/)
  assert.match(questions[2][1], /Readable small view/)
  const score = compare(d.cases, a, b, b, a)
  await assert.rejects(review(next, c, d, 'diff', score), Abstain)
  assert.deepEqual(
    questions.map((x) => x[0]),
    ['codex', 'claude', 'gemini', 'codex'],
  )
  await assert.rejects(next('extra', '', {}), /budget/)
})
test('answers are bound to the exact question, previous output and base on every resume', async (t) => {
  const exchange = folder(t)
  const ask = () => transport({ exchange, update: () => {} })('scout', 'question', {})
  let answer
  await assert.rejects(ask(), (e) => {
    answer = e.message.split('\nANSWER ')[1]
    return e instanceof Pause
  })
  writeFileSync(answer, '{"n":1}')
  assert.deepEqual(await ask(), { n: 1 })
  writeFileSync(answer, '{"n":2}')
  await assert.rejects(ask(), /changed/)
  await assert.rejects(transport({ exchange, update: () => {} })('scout', 'different', {}), /changed/)
  pin(exchange, 'trial', 'base1')
  assert.throws(() => pin(exchange, 'trial', 'base2'))
})
test('retries learn from the previous veto, yield to new feedback and stop after two attempts', () => {
  const open = [{ id: 'one' }, { id: 'two' }],
    m = {}
  const queue = (base) => queueIdeas(open, base, m, true)
  const entry = queue('a')[0]
  learnFailure(m, entry, { discovery: idea }, 'weak control')
  assert.equal(queue('a')[0].signal.id, 'two')
  const retry = queue('a')[1]
  assert.equal(retry.lessons[0].reason, 'weak control')
  learnFailure(m, retry, { discovery: idea }, 'veto')
  assert.equal(queue('a').length, 1)
  assert.equal(queue('b').length, 2)
  m['published-one'] = 70
  assert.equal(queue('b').length, 1)
})
test('unsafe scopes, changed controls and non-unique or stale edits fail closed', () => {
  for (const name of [
    '../outside',
    '/root',
    'docs/../cli',
    '.github/workflows/ci.yml',
    '.codex/hooks.json',
    'a.test.mjs',
    'scripts/test-manifest-hash.mjs',
    'package.json',
    'scripts/validate-agent-os.mjs',
  ])
    assert.equal(writable(name), false, name)
  const c = materials(idea, files)
  for (const edit of [
    { path: 'docs-site/guide/display.md' },
    { before: 'missing' },
    { after: 'process.env.SECRET' },
    { after: 'fetch()' },
    { before: ' ' },
    { before: 's' },
  ])
    assert.throws(() => applyEdits([{ ...edits[0], ...edit }], c))
  assert.throws(() => validateDesign({ ...experiment, cases: [cases[0], cases[1], cases[1]] }))
  assert.throws(() =>
    validateDesign({ ...experiment, cases: [...cases, { name: 'null', expected: null, set: 'train' }] }),
  )
  assert.throws(() => suite('/tmp', [], () => 'TAP version 13'))
})
test('no effect, broken controls, unstable results or any regression are vetoes', () => {
  const a = [0, 0, true],
    b = [4, 8, true]
  for (const x of [
    [4, 0, true],
    [0, 8, true],
    [0, 0, false],
  ])
    assert.throws(() => training(cases, x, x), Abstain)
  assert.throws(() => training(cases, a, b), Abstain)
  for (const x of [
    [4, 8, false],
    [4, 0, true],
    [0, 8, true],
  ])
    assert.throws(() => compare(cases, a, x, x, a), Abstain)
  assert.throws(() => compare(cases, a, b, b, b), Abstain)
  assert.throws(() => compare(cases, a, b, a, a), Abstain)
})
test('stored video experiment reproduces all public scores from raw observations', () => {
  const load = (path) => JSON.parse(readFileSync(new URL('../' + path, import.meta.url)))
  const report = load('web/data/discovery.json')
  const d = validateDesign(load('examples/discovery/video.json'))
  const {
    observations: { original: a, candidate: b },
  } = load('examples/discovery/observations.json')
  assert.equal(digest(JSON.stringify(d)), report.experiment.seal)
  assert.equal(training(d.cases, a, a).length, 2)
  assert.deepEqual(compare(d.cases, a, b, b, a).outcomes, report.experiment.outcomes)
})
const docker = process.env.DARWIN_ISOLATION === 'docker'
const skip = !docker && (process.platform !== 'linux' || !existsSync('/usr/bin/bwrap'))
test(
  'sandbox hides host files, credentials, worktree metadata and network and prevents writes',
  { skip },
  (t) => {
    const dir = folder(t)
    writeFileSync(join(dir, 'marker'), 'unchanged')
    const code = `import fs from 'node:fs'
    import os from 'node:os'
    let ok=false
    try{fs.writeFileSync('marker','changed')}catch{ok=true}
    console.log(JSON.stringify([ok,fs.existsSync('/workspace'),fs.existsSync('/repo/.git'),Object.keys(os.networkInterfaces()).filter(x=>x!=='lo'),process.env.PATH.includes('/bin'),process.env.DARWIN_HOME??null]))`
    assert.deepEqual(JSON.parse(isolate(dir, ['--input-type=module', '-'], code)), [
      true,
      false,
      false,
      [],
      true,
      null,
    ])
    assert.equal(readFileSync(join(dir, 'marker'), 'utf8'), 'unchanged')
    assert.throws(() => isolate(dir, ['--input-type=module', '-'], 'throw Error("bad")'), /probe-error/)
  },
)
test(
  'complete trial and replay on an unrelated component with an invented numerical oracle',
  { skip },
  async (t) => {
    const dir = folder(t),
      work = join(dir, 'work'),
      out = join(dir, 'out'),
      exchange = join(dir, 'agents'),
      tmp = join(dir, 'tmp')
    mkdirSync(work)
    git(work, 'init')
    git(work, 'config', 'user.name', 'Local test')
    git(work, 'config', 'user.email', 'test@example.org')
    git(work, 'remote', 'add', 'origin', 'https://github.com/sockulags/agent-os.git')
    for (const [path, content] of [
      ...files,
      ['cli/example.test.mjs', "import test from 'node:test';test('known behavior',()=>{})"],
      ...[
        'scripts/validate-agent-os.mjs',
        'scripts/test-validate-agent-os.mjs',
        'scripts/test-eval-agent-behavior.mjs',
        'experimental/agent-os-beta/scripts/lint-contract.mjs',
        'plugins/agent-os-dev/skills/batch-work/scripts/test-manifest-hash.mjs',
      ].map((p) => [p, '// validator']),
    ]) {
      mkdirSync(dirname(join(work, path)), { recursive: true })
      writeFileSync(join(work, path), content + '\n')
    }
    git(work, 'add', '.')
    git(work, 'commit', '-m', 'baseline')
    const base = git(work, 'rev-parse', 'HEAD')
    enqueue(dir, 'Labels overlap on a large display.')
    const signal = ideas(dir)[0]
    const run = () =>
      discover({ work, tmp, dir, out, signal, base, exchange, update: () => {}, request: () => {} })
    for (const reply of [idea, experiment, { edits }, { accept: true, reason: 'Both widths checked' }]) {
      await assert.rejects(run(), (e) => {
        if (!(e instanceof Pause)) return false
        writeFileSync(e.message.split('\nANSWER ')[1], JSON.stringify(reply))
        return true
      })
      git(work, 'restore', '--staged', '--worktree', '.')
    }
    const trial = await run()
    assert.equal(trial.checks.candidate, 1)
    git(work, 'commit', '-m', 'fix')
    const r = {
      job: 'discovery',
      target: 'agent/beta-skeleton',
      experiment: trial.result,
      base,
      head: git(work, 'rev-parse', 'HEAD'),
      checks: trial.checks,
    }
    const rf = join(out, 'report.json'),
      ef = join(out, 'experiment.json')
    writeFileSync(rf, JSON.stringify(r))
    assert.equal(repeatExperiment(work, rf, ef).holdout.gains, 1)
    writeFileSync(ef, JSON.stringify({ ...experiment, method: 'Different experiment' }))
    assert.throws(() => repeatExperiment(work, rf, ef), /Mismatched/)
  },
)
