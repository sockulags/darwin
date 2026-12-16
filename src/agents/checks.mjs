import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { script, suite, root, mutate, digest, testCode, git } from './history.mjs'

export function run(cwd, home, args, input) {
  const env = { HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home, NO_COLOR: '1' }
  for (const name of ['PATH', 'SystemRoot', 'ComSpec', 'PATHEXT', 'LANG'])
    if (process.env[name]) env[name] = process.env[name]
  const p = spawnSync(process.execPath, args, {
    cwd,
    env,
    input,
    encoding: 'utf8',
    timeout: 240000,
    maxBuffer: 16000000,
  })
  if (p.error || p.signal || p.status == null) throw Error('Verifier failed or exceeded time limit')
  return p
}
export function replayPair(work, home, task, pair, historical) {
  // The program is fixed. Agent output is read from stdin as JSON data.
  const program = `import {readFileSync} from 'node:fs'
    const {userDecision}=await import(process.argv[1])
    console.log(JSON.stringify(JSON.parse(readFileSync(0,'utf8')).map(s=>userDecision(s)?.field??null)))`
  const result = {}
  for (const [stage, text] of [
    ['before', historical.before],
    ['fixed', historical.fixed],
    ['beta', readFileSync(join(work, script), 'utf8')],
  ]) {
    const file = join(home, 'decision.mjs')
    writeFileSync(file, text)
    const p = run(
      home,
      home,
      [
        '--permission',
        '--allow-fs-read=' + file,
        '--input-type=module',
        '-e',
        program,
        pathToFileURL(file).href,
      ],
      JSON.stringify([pair.negative, pair.positive]),
    )
    if (p.status !== 0) throw Error('Could not replay ' + task.id + ' on ' + stage)
    result[stage] = JSON.parse(p.stdout)
  }
  const correct = ([neg, pos]) => neg === null && pos === task.field
  const verified = result.before[0] === task.field && correct(result.fixed) && correct(result.beta)
  return { ...result, verified }
}

export function tests(work, home, files, expectedFailure) {
  const p = run(work, home, ['--test', '--test-reporter=tap', '--test-concurrency=2', ...files])
  const counts = {}
  for (const k of ['pass', 'fail', 'skipped', 'cancelled', 'todo']) {
    const count = p.stdout.match(new RegExp('^# ' + k + ' (\\d+)\r?$', 'm'))
    if (!count) throw Error('Incomplete test report for ' + files[0])
    counts[k] = Number(count[1])
  }
  const failed = expectedFailure ? 1 : 0
  if (
    p.status !== failed ||
    counts.fail !== failed ||
    !counts.pass ||
    counts.skipped ||
    counts.cancelled ||
    counts.todo ||
    (failed && !p.stdout.includes('not ok ' + (counts.pass + 1) + ' - ' + expectedFailure))
  ) {
    throw Error(
      'Unexpected suite outcome (' +
        counts.pass +
        ' passed, ' +
        counts.fail +
        ' failed). ' +
        (expectedFailure
          ? 'Mutation must escape existing tests and fail only ' + expectedFailure
          : 'All tests must pass.'),
    )
  }
  return counts.pass
}
export function verify(work, home, chosen, update) {
  const files = readdirSync(join(work, root, 'scripts'))
    .filter((f) => f.endsWith('.test.mjs'))
    .map((f) => root + '/scripts/' + f)
  if (!files.includes(suite)) throw Error('No target suite')
  const src = join(work, script),
    test = join(work, suite)
  const original = readFileSync(src, 'utf8'),
    existing = readFileSync(test, 'utf8')
  const eol = existing.includes('\r\n') ? '\r\n' : '\n'
  const code = (items) => existing + testCode(items).replaceAll('\n', eol)
  const report = { mutations: [] }
  update('baseline')
  report.baseline = tests(work, home, files)
  for (const candidate of chosen) {
    const { task } = candidate
    update('mutation-' + task.id)
    const name = task.name
    if (existing.includes(name)) throw Error('Already covered: ' + name)
    try {
      writeFileSync(src, mutate(original, task))
      const previous = tests(work, home, [suite])
      writeFileSync(test, code([candidate]))
      if (tests(work, home, [suite], name) !== previous) throw Error('Mismatch in test counts')
      report.mutations.push({ id: task.id, phrase: task.phrase, unchangedPassed: previous, newFailed: 1 })
    } finally {
      writeFileSync(src, original)
      writeFileSync(test, existing)
    }
  }
  update('candidate')
  writeFileSync(test, code(chosen))
  report.candidate = tests(work, home, files)
  if (report.candidate !== report.baseline + chosen.length) throw Error('Test count does not match')
  if (run(work, home, [root + '/scripts/lint-contract.mjs']).status) throw Error('Contract lint failed')
  git(work, 'diff', '--check')
  if (
    git(work, 'status', '--porcelain', '--untracked-files=all') !== ' M ' + suite ||
    readFileSync(test, 'utf8') !== code(chosen)
  )
    throw Error('Unexpected changes outside proposed tests')
  const patch = git(work, 'diff', '--no-ext-diff', '--', suite) + '\n'
  return { patch, report: { ...report, sha256: digest(patch) } }
}
