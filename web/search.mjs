import { decision } from './pairs.mjs'
const object = (value) => value && typeof value === 'object' && !Array.isArray(value)
const check = (condition, message) => {
  if (!condition) throw Error(message)
}

function pair(s, cases, a, b, repeats, run, runtime) {
  const { fingerprint, platform, node } = runtime
  const data = {
    title: s.title,
    A: fingerprint(JSON.stringify(a)),
    B: fingerprint(JSON.stringify(b)),
    hashes: s.hashes,
    node,
    platform,
    started: new Date().toISOString(),
    cases: cases.map((t) => ({ name: t.name, file: s.suite })),
    repeats,
    runs: [],
  }
  for (let round = 1; round <= repeats; round++) {
    for (const arm of round % 2 ? ['A', 'B'] : ['B', 'A']) {
      const results = cases.map((item) => run(s, item, arm === 'A' ? a : b, round))
      data.runs.push({ round, arm, results })
    }
  }
  data.decision = decision(data)
  return data
}

export function evaluatePlan(s, repeats, search, run, runtime) {
  const { equal } = runtime
  check(Number.isInteger(repeats) && repeats >= 1 && repeats <= 100, 'Use 1–100 rounds')
  const train = s.cases.filter((c) => c.split !== 'holdout')
  const holdout = s.cases.filter((c) => c.split === 'holdout')
  check(train.length, 'No development cases')
  if (!search) {
    check(object(s.candidate), 'Expected candidate')
    return pair(s, train, s.baseline, s.candidate, repeats, run, runtime)
  }
  check(
    repeats >= 2 && holdout.length && object(s.mutations),
    'Search needs repeats, mutations and holdout cases',
  )
  const fields = Object.entries(s.mutations)
  check(
    fields.length > 0 &&
      fields.length <= 12 &&
      fields.every(
        ([k, v]) => Object.hasOwn(s.baseline, k) && Array.isArray(v) && v.length > 0 && v.length <= 10,
      ),
    'Use 1–12 baseline fields and up to 10 alternatives per field',
  )
  const budget = s.maxTrials ?? 12
  check(Number.isInteger(budget) && budget >= 1 && budget <= 100, 'maxTrials must be 1–100')
  // Only training cases influence the path. Do not retry after seeing a holdout failure.
  let current = s.baseline
  const trials = []
  const visited = [current]
  for (let generation = 1; trials.length < budget; generation++) {
    let best
    for (const [field, values] of fields) {
      for (const value of values) {
        if (trials.length >= budget) break
        const variant = { ...current, [field]: value }
        if (visited.some((v) => equal(variant, v))) continue
        visited.push(variant)
        const result = pair(s, train, current, variant, repeats, run, runtime)
        const trial = {
          generation,
          field,
          value,
          parent: result.A,
          hash: result.B,
          ...result.decision,
          kept: false,
          observations: result.runs.map((r) => ({
            arm: r.arm,
            round: r.round,
            failed: r.results.filter((x) => x.status === 'fail').map((x) => x.name),
          })),
        }
        trials.push(trial)
        if (trial.status === 'review' && (!best || trial.totals.win > best.trial.totals.win))
          best = { trial, variant }
      }
    }
    if (!best) break
    best.trial.kept = true
    current = best.variant
  }
  const final = pair(s, holdout, s.baseline, current, repeats, run, runtime)
  final.search = { trials, selected: current, trainingCases: train.length, holdoutCases: holdout.length }
  return final
}
