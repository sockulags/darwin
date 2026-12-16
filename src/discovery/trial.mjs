import { join } from 'node:path'
import { writeFileSync } from 'node:fs'
import { git, digest } from '../agents/history.mjs'
import { write } from '../night/learn.mjs'
import { snapshot, isolate, suite } from './runner.mjs'
import {
  catalog,
  evidence,
  plan,
  materials,
  design,
  build,
  review,
  scalar,
  Abstain,
  transport,
  pin,
} from './protocol.mjs'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export function observe(dir, d) {
  const stdout = isolate(dir, ['--input-type=module', '-'], d.probe)
  let a
  try {
    a = JSON.parse(stdout)
  } catch {}
  if (!Array.isArray(a) || a.length !== d.cases.length || !a.every(scalar))
    throw new Abstain('Malformed observations')
  return a
}
export function training(cases, a, repeat) {
  if (!same(a, repeat)) throw new Abstain('unstable-baseline')
  const good = (c, i) => c.expected === a[i]
  for (const set of ['train', 'holdout']) {
    if (!cases.some((c, i) => c.set === set && !good(c, i))) throw new Abstain('no-gap-' + set)
  }
  if (cases.some((c, i) => c.set === 'control' && !good(c, i))) throw new Abstain('broken-control')
  return cases.map((c, i) => ({ ...c, observed: a[i] })).filter((c) => c.set === 'train')
}
export function compare(cases, a, b, again, original) {
  if (!same(a, original) || !same(b, again)) throw new Abstain('unstable-replay')
  const outcomes = cases.map(({ name, set, expected }, i) => ({
    name,
    set,
    before: a[i] === expected,
    after: b[i] === expected,
  }))
  const summarize = (set) => {
    const rows = outcomes.filter((c) => c.set === set)
    const before = rows.filter((c) => c.before).length,
      after = rows.filter((c) => c.after).length
    return {
      total: rows.length,
      before,
      after,
      gains: rows.filter((c) => !c.before && c.after).length,
      losses: rows.filter((c) => c.before && !c.after).length,
    }
  }
  if (outcomes.some((c) => !c.after)) throw new Abstain('missed-case')
  return {
    training: summarize('train'),
    holdout: summarize('holdout'),
    controls: summarize('control'),
    outcomes,
  }
}
function stage(work, changes) {
  const paths = Object.keys(changes).sort()
  for (const file of paths) writeFileSync(join(work, file), changes[file])
  git(work, 'add', '--', ...paths)
  git(work, 'diff', '--cached', '--check')
  if (
    !same(git(work, 'diff', '--cached', '--name-only').split('\n').sort(), paths) ||
    git(work, 'diff', '--name-only') ||
    git(work, 'ls-files', '--others', '--exclude-standard')
  )
    throw Error('Unexpected change')
  for (const f of paths) {
    const object = git(work, 'hash-object', '--no-filters', f)
    if (object !== git(work, 'rev-parse', ':' + f)) throw Error('Index mismatch')
  }
  return git(work, 'diff', '--cached', '--no-ext-diff') + '\n'
}

export async function discover({
  work,
  tmp,
  dir,
  out,
  signal,
  base,
  lessons = [],
  exchange,
  providers,
  update,
  request,
  record = () => {},
}) {
  const files = catalog(work)
  const input = evidence(dir, signal, files)
  if (!input) throw new Abstain('weak-signal')
  if (lessons.length) {
    input.previous = lessons
    input.constraint =
      'Propose a materially different hypothesis informed by this rejection. Do not retry the same edit, weaken any control, or repeat the rejected measurement. Abstain if there is no distinct idea.'
  }
  pin(exchange, 'trial', base + signal.id)
  const roles = []
  const next = transport({
    exchange,
    providers,
    update(role, client) {
      roles.push({ role, client })
      request(role)
    },
  })
  const proposal = await plan(next, input, files)
  if (lessons.some((l) => l.title === proposal.title)) throw new Abstain('repeated-hypothesis')
  record(proposal)
  const context = materials(proposal, files)
  const experiment = await design(next, context)
  const seal = digest(JSON.stringify(experiment))
  write(out, 'experiment.json', experiment)
  const a = join(tmp, 'original'),
    b = join(tmp, 'modified')
  snapshot(work, a)
  update('probe-beta')
  const original = observe(a, experiment)
  const train = training(experiment.cases, original, observe(a, experiment))
  const changes = await build(next, context, train)
  snapshot(work, b, changes)
  update('probe-candidate')
  const candidate = observe(b, experiment)
  const stats = compare(experiment.cases, original, candidate, observe(b, experiment), observe(a, experiment))
  const patch = stage(work, changes)
  record({ ...proposal, method: experiment.method, seal, ...stats })
  const audit = { ...context, feedback: input.feedback, previous: input.previous }
  const reason = await review(next, audit, experiment, patch, { ...stats, original, candidate })
  const list = git(work, 'ls-files', '*.test.mjs').split('\n').filter(Boolean)
  if (!list.length) throw Error('No repository tests')
  update('baseline')
  const before = suite(a, list)
  update('candidate')
  const after = suite(b, list)
  if (!same(before, after)) throw Error('Suite coverage changed')
  const checks = {
    patch,
    sha256: digest(patch),
    baseline: before.passed,
    candidate: after.passed,
    skipped: after.skipped.length,
  }
  write(out, 'verification.json', {
    ...checks,
    patch: undefined,
    skips: after.skipped,
    observations: { original, candidate },
  })
  return {
    files: changes,
    checks,
    result: {
      ...proposal,
      files: Object.keys(changes),
      method: experiment.method,
      reason,
      roles,
      seal,
      ...stats,
    },
  }
}
