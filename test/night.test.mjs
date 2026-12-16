import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classify, record, collect, capture } from '../src/night/learn.mjs'
import { slot, takeSlot, saveSettings, getSettings, webSettings } from '../src/night/schedule.mjs'
import { configure } from '../src/night/hooks.mjs'
import { lock, rank, fingerprint } from '../src/night/night.mjs'
import { policies, pairedScore, evaluatePolicy } from '../src/night/policy.mjs'
import { score, proposals } from '../src/night/grammar.mjs'
import { verdict } from '../src/night/publish.mjs'
import { target, repoName } from '../src/agents/history.mjs'

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'night study-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('corrections in two sessions change the experiment queue without retaining either message', (t) => {
  const dir = folder(t)
  const log = join(dir, 'no-such-log')
  const event = {
    hook_event_name: 'UserPromptSubmit',
    session_id: 'private-run',
    prompt: 'Nej, du missade att verifiera kund-id 42',
  }
  capture(dir, event)
  capture(dir, event)
  capture(dir, { ...event, agent_id: 'worker' })
  capture(dir, { ...event, role: 'assistant', session_id: 'another' })
  capture(dir, { ...event, prompt: 'Implementera testet' })
  const first = collect(dir, [], log)
  assert.equal(first.total, 1)
  assert.equal(first.counts.verification, 1)
  assert.deepEqual(
    rank(first).map((j) => j.job),
    ['reminders'],
  )
  capture(dir, { ...event, hook_event_name: 'BeforeAgent', session_id: 'a-second-session' })
  const second = collect(dir, [], log)
  assert.equal(second.total, 2)
  assert.equal(rank(second)[0].job, 'verification')
  assert.doesNotMatch(
    readFileSync(join(dir, 'signals.jsonl'), 'utf8'),
    /private-run|kund-id|verifiera|a-second/,
  )
  assert.throws(() => record(dir, 'private note'))
})
test('correction classification is stable across Swedish and English topics', () => {
  for (const [text, topic] of [
    ['Nej, ändra bara knappen', 'scope'],
    ['I meant the acceptance criteria', 'acceptance'],
    ['Reproducera först med ett rött test', 'regression'],
    ['Spara lärdomen', 'lesson'],
    ['Stoppa inte nu', 'closure'],
    ['I asked for evidence', 'verification'],
    ['Unrelated', 'other'],
  ])
    assert.equal(classify(text), topic)
})
test('Agent OS logs, manual entries and owner-only feedback have separate identities', (t) => {
  const dir = folder(t)
  const log = join(dir, 'input.jsonl')
  const row = { kind: 'run', id: 'sensitive/private', decisionRevision: 2, reason: 'I meant scope only.' }
  writeFileSync(
    log,
    [
      row,
      row,
      { ...row, kind: 'review', id: 'r' },
      { ...row, id: 'd', reason: 'New goal: x' },
      { kind: 'run', id: 'x', lessons: 1 },
    ]
      .map((r) => JSON.stringify(r))
      .join('\n') + '\n{',
  )
  const comment = { id: 1, user: { login: 'sockulags' }, body: '/darwin wrong branch' }
  record(dir, 'closure')
  const stats = collect(dir, [comment, comment, { ...comment, id: 2, user: { login: 'other' } }], log)
  assert.deepEqual(stats.sources, { log: 2, manual: 1, github: 1, hook: 0 })
  assert.equal(stats.counts.scope, 2)
  assert(!JSON.stringify(stats).includes('sensitive'))
})
test('hook installation and removal preserve unrelated configuration', () => {
  const existing = {
    extra: true,
    hooks: { UserPromptSubmit: [{ matcher: 'x', hooks: [{ type: 'command', command: 'first' }] }] },
  }
  for (const id of ['codex', 'claude', 'gemini']) {
    const config = structuredClone(existing)
    configure(config, id, 'darwin capture', false)
    configure(config, id, 'darwin capture', false)
    assert.equal(JSON.stringify(config).split('darwin capture').length, 2)
    assert.deepEqual(configure(config, id, 'darwin capture', true), existing)
  }
})
test('a run owns a single lock, and two watchers cannot claim the same local night', (t) => {
  const dir = folder(t),
    settings = { zone: 'Europe/Stockholm', at: '02:00' }
  const release = lock(dir)
  assert.throws(() => lock(dir), /owns/)
  assert.equal(takeSlot(dir, settings, new Date('2026-03-29T01:10Z')), false)
  release()
  // Spring forward skips 02. Fall back repeats 02. Count one run each night.
  assert.equal(takeSlot(dir, settings, new Date('2026-03-29T01:10Z')), true)
  assert.equal(takeSlot(dir, settings, new Date('2026-10-25T00:02Z')), true)
  assert.equal(takeSlot(dir, settings, new Date('2026-10-25T01:02Z')), false)
  assert.equal(takeSlot(dir, settings, new Date('2026-10-26T14:00Z')), false)
  assert.throws(() => slot(new Date(), '25:12', settings.zone))
  assert(!existsSync(join(dir, 'running.json')))
})
test('schedule fields never accept arbitrary commands or paths', (t) => {
  const dir = folder(t),
    input = { at: '03:00', enabled: true, pr: false, providers: 'codex,gemini' }
  assert.equal(getSettings(dir).enabled, false)
  saveSettings(dir, input)
  assert.equal(getSettings(dir).at, '03:00')
  for (const bad of [
    { at: '3am' },
    { providers: 'codex' },
    { providers: 'codex,bash' },
    { repo: '/tmp' },
    { pr: 'true' },
  ])
    assert.throws(() => webSettings({ ...input, ...bad }))
})
test('the reminder search only expands words from the binding grammar in its advisory sibling', () => {
  const header =
    'function userDecision(){ return text ?? /^(?:byt ut|byt) (?:det |the )?(målet|omfattningen) more/ }'
  const source =
    header + 'export function nearDecision(prompt) {return /(?:byt) (?:det |the )?(?:målet) /.test(prompt)}'
  const candidates = proposals(source)
  assert.equal(candidates.length, 3)
  assert(candidates.every((c) => c.source.startsWith(header)))
  assert.deepEqual(candidates.at(-1).words, ['byt ut', 'omfattningen'])
  assert.deepEqual(proposals(candidates.at(-1).source), [])
  assert.deepEqual(proposals(source.replace('byt ut', '.*')), [])
  assert.throws(() => score([{ remind: true }], [[null, false]], [[{ field: 'close' }, true]]))
  assert.equal(score([{ remind: true }], [[null, true]], [[null, false]]).losses, 1)
})
test('instruction studies require a stable gain on each client, reject ties and never interpret answers as code', async () => {
  const p = policies.verification,
    correct = p.cases.map((pair) => pair[1])
  const miss = [1, ...correct.slice(1)]
  assert.equal(pairedScore(p, [miss, correct, correct, correct]).unstable, 1)
  assert.equal(pairedScore(p, [correct, miss, miss, correct]).losses, 1)
  assert.throws(() => pairedScore(p, [miss, miss, miss, []]))
  const ids = ['codex', 'gemini']
  const run = (mode) =>
    evaluatePolicy(
      'verification',
      p.anchor,
      ids,
      () => {},
      async (id, text) => {
        const row = text.includes(p.replacement) || id === mode ? correct : miss
        return JSON.stringify(text.includes('["Both screenshots') ? row.toReversed() : row)
      },
    )
  const pass = await run('none')
  assert.equal(pass.files[p.file], p.replacement)
  assert.equal(pass.result.holdout.gains, 2)
  assert.equal((await run('gemini')).files, null)
  assert.equal(await evaluatePolicy('verification', p.anchor, ['codex'], () => {}), undefined)
  await assert.rejects(
    evaluatePolicy(
      'verification',
      p.anchor,
      ids,
      () => {},
      async () => '{bad code}',
    ),
  )
  const key = (n) => fingerprint('verification', p.anchor, ids, { counts: { verification: n } })
  assert.equal(key(2), key(3))
  assert.notEqual(key(2), key(4))
})
test('ready requires green Validate on this exact branch, base and PR head', () => {
  const repo = { full_name: repoName }
  const pr = {
    head: { ref: 'agent/darwin-night', sha: 'h', repo },
    base: { ref: target, sha: 'b', repo },
    mergeable: true,
    state: 'open',
  }
  const run = {
    name: 'Validate',
    event: 'pull_request',
    status: 'completed',
    conclusion: 'success',
    head_sha: 'h',
    head_branch: pr.head.ref,
    id: 1,
  }
  assert.equal(verdict(pr, [run], 'h', 'b'), 'ready')
  for (const change of [
    { event: 'push' },
    { head_sha: 'other' },
    { status: 'queued' },
    { head_branch: 'wrong' },
    { name: 'Docs' },
  ])
    assert.equal(verdict(pr, [{ ...run, ...change }], 'h', 'b'), 'pending')
  assert.equal(verdict(pr, [run, { ...run, id: 2, conclusion: 'failure' }], 'h', 'b'), 'ci-failed')
  assert.equal(verdict(pr, [run], 'h', 'new'), 'stale')
  assert.equal(verdict({ ...pr, mergeable: false }, [run], 'h', 'b'), 'conflict')
  assert.equal(verdict({ ...pr, base: { ...pr.base, ref: 'main' } }, [run], 'h', 'b'), 'stale')
})

test('a later push to the same PR cannot inherit local evidence', async () => {
  const { previousProof } = await import('../src/night/publish.mjs')
  const pr = { state: 'open', head: { sha: 'abc' } }
  const saved = { head: 'abc', base: 'base' }
  assert.equal(previousProof(pr, saved, 'base'), undefined)
  assert.equal(previousProof(pr, null, 'base'), 'unverified')
  assert.equal(previousProof(pr, saved, 'other'), 'unverified')
  assert.equal(previousProof({ ...pr, head: { sha: 'new' } }, saved, 'base'), 'unverified')
})
test('a stopped watcher does not hide the saved web schedule', async (t) => {
  const dir = folder(t)
  const { dashboard } = await import('../src/night/schedule.mjs')
  const watch = { heartbeat: new Date().toISOString(), at: '23:55' }
  writeFileSync(join(dir, 'watch.json'), JSON.stringify(watch))
  assert.equal(dashboard(dir).watch, null)
  writeFileSync(join(dir, 'watch.json'), JSON.stringify({ ...watch, pid: process.pid }))
  assert.equal(dashboard(dir).watch.at, '23:55')
})
