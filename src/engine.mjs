import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { evaluatePlan } from '../web/search.mjs'

const fingerprint = (data) => createHash('sha256').update(data).digest('hex')
const object = (value) => value && typeof value === 'object' && !Array.isArray(value)
const check = (condition, message) => {
  if (!condition) throw Error(message)
}

// Only the input and settings go to the driver. The parent owns the exact-match oracle.
function execute(spec, item, settings, round) {
  const temp = mkdtempSync(join(tmpdir(), 'darwin-task-'))
  try {
    const start = performance.now()
    const result = spawnSync(process.execPath, [spec.driver], {
      input: JSON.stringify({ input: item.input, settings, round }),
      encoding: 'utf8',
      cwd: temp,
      timeout: spec.timeoutMs,
      maxBuffer: 1024 * 1024,
      killSignal: 'SIGKILL',
      env: { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp },
    })
    if (result.error || result.status !== 0)
      throw Error(
        'Driver stopped for ' + item.name + ': ' + (result.error?.message ?? result.stderr.slice(-500)),
      )
    let output
    try {
      output = JSON.parse(result.stdout)
    } catch {
      throw Error('Driver returned invalid JSON for ' + item.name)
    }
    const ok = isDeepStrictEqual(output, item.expected)
    const row = {
      file: spec.suite,
      name: item.name,
      status: ok ? 'pass' : 'fail',
      ms: Math.round(performance.now() - start),
    }
    if (!ok)
      row.error = (
        'Expected ' +
        JSON.stringify(item.expected) +
        '\nReceived ' +
        JSON.stringify(output)
      ).slice(0, 2000)
    return row
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}

export function readSpec(path) {
  const raw = readFileSync(path)
  const s = JSON.parse(raw)
  check(
    object(s) && typeof s.title === 'string' && s.title.trim() && s.title.length <= 100,
    'Give the plan a short title',
  )
  check(typeof s.driver === 'string' && object(s.baseline), 'Expected driver and baseline')
  s.driver = resolve(dirname(path), s.driver)
  s.suite = s.title
  s.timeoutMs ??= 30000
  check(Number.isInteger(s.timeoutMs) && s.timeoutMs > 0 && s.timeoutMs <= 3600000, 'Invalid timeout')
  check(Array.isArray(s.cases) && s.cases.length > 0 && s.cases.length <= 2500, 'Use 1–2500 cases')
  const seen = new Set()
  for (const item of s.cases) {
    check(
      object(item) &&
        typeof item.name === 'string' &&
        item.name.trim() &&
        item.name.length < 2048 &&
        !seen.has(item.name) &&
        Object.hasOwn(item, 'input') &&
        Object.hasOwn(item, 'expected') &&
        [undefined, 'train', 'holdout'].includes(item.split),
      'Invalid or duplicate case',
    )
    seen.add(item.name)
  }
  s.hashes = { plan: fingerprint(raw), driver: fingerprint(readFileSync(s.driver)) }
  return s
}

export function evaluate(s, repeats, search = false, run = execute) {
  return evaluatePlan(s, repeats, search, run, {
    fingerprint,
    equal: isDeepStrictEqual,
    node: process.version,
    platform: process.platform,
  })
}
