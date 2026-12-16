import { chooseFile } from './context.mjs'
import { evaluatePlan } from './search.mjs'

function check(spec, item, settings) {
  const start = performance.now()
  const output = chooseFile(item.input, settings)
  const pass = output === item.expected
  return {
    file: spec.suite,
    name: item.name,
    status: pass ? 'pass' : 'fail',
    ms: performance.now() - start,
    error: pass ? undefined : 'Förväntade ' + item.expected + ', fick ' + output,
  }
}

// The public toy plan contains only booleans and numbers. Its readable settings serve as IDs.
export function simulate(plan, limit, weight) {
  const spec = {
    ...plan,
    suite: plan.title,
    mutations: { fold: [true], pathWeight: [weight, 5] },
    maxTrials: limit,
  }
  const data = evaluatePlan(spec, 3, true, check, {
    equal: (a, b) => a.fold === b.fold && a.pathWeight === b.pathWeight,
    fingerprint: (value) => value,
    platform: 'browser',
  })
  data.controls = { limit, weight }
  return data
}
