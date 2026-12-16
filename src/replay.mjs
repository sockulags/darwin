import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join, delimiter, dirname } from 'node:path'
import os from 'node:os'
import { pathToFileURL } from 'node:url'
import { compare } from '../web/pairs.mjs'

const here = import.meta.dirname
const A = '039ebb6095c22e4b20f2c88f9ec558e79d7e3331'
const B = 'b3fc92355cda75e15924f4fe513a40417b37c147'
const read = (name) => fs.readFileSync(join(here, name))
const changes = ['gate.mjs', 'gate-command.mjs', 'gate-worktree.mjs']
const suite = ['gate-command.test.mjs', 'gate-worktree.test.mjs', 'gate-session.test.mjs', 'darwin.test.mjs']
const hash = (b) => createHash('sha256').update(b).digest('hex')

function snapshot(repo, root) {
  for (const [name, id] of Object.entries(JSON.parse(read('fixtures.json')))) {
    const old = name.startsWith('overrides/')
    const relative = old ? name.replace('overrides/', 'scripts/') : name.slice('sample/beta/'.length)
    const file = join(root, name)
    const data = execFileSync('git', [
      '-C',
      repo,
      'show',
      (old ? A : B) + ':experimental/agent-os-beta/' + relative,
    ])
    const blob = createHash('sha1')
      .update('blob ' + data.length + '\0')
      .update(data)
      .digest('hex')
    if (blob !== id) throw Error('Different Git blob for ' + name)
    fs.mkdirSync(dirname(file), { recursive: true })
    fs.writeFileSync(file, data)
  }
}
function invoke(root, arm, patched, cutoff) {
  const temp = fs.mkdtempSync(join(root, 'arm-'))
  const cwd = join(temp, 'beta'),
    scripts = join(cwd, 'scripts')
  fs.cpSync(join(root, 'sample/beta'), cwd, { recursive: true })
  if (arm === 'A') for (const f of changes) fs.copyFileSync(join(root, 'overrides', f), join(scripts, f))
  const env = {
    PATH: [dirname(process.execPath), process.env.PATH].join(delimiter),
    HOME: temp,
    USERPROFILE: temp,
    TEMP: temp,
    TMPDIR: temp,
    TMP: temp,
    LANG: 'C.UTF-8',
    TZ: 'UTC',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: join(temp, 'empty-config'),
    GIT_TERMINAL_PROMPT: '0',
  }
  for (const k of ['SystemRoot', 'COMSPEC', 'PATHEXT', 'WINDIR']) if (process.env[k]) env[k] = process.env[k]
  if (patched) {
    execFileSync('git', ['apply', '-p3', join(here, 'seed-time.patch')], { cwd, env })
    if (!fs.readFileSync(join(scripts, 'gate-session.test.mjs'), 'utf8').includes('repository({ commitDate:'))
      throw Error('Seed patch did not apply')
  }
  fs.copyFileSync(join(here, 'probes.fixture'), join(scripts, 'darwin.test.mjs'))
  const start = Date.now()
  const proc = spawnSync(
    process.execPath,
    [
      '--test',
      '--test-concurrency=2',
      '--test-reporter=' + pathToFileURL(join(here, 'reporter.mjs')).href,
      ...suite.map((f) => join(scripts, f)),
    ],
    { cwd, env, timeout: 180000, encoding: 'utf8', maxBuffer: 10e6 },
  )
  if (proc.error || ![0, 1].includes(proc.status) || !proc.stdout.trim())
    throw Error(String(proc.error ?? proc.stderr))
  const results = proc.stdout
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l))
  for (const t of results) {
    if (!suite.includes(t.file) || !t.line || t.status === 'skip') throw Error('Invalid result for ' + t.file)
    if (t.error) t.error = t.error.replaceAll(temp, '<temp>').replaceAll(temp.replaceAll('\\', '/'), '<temp>')
    t.group =
      t.file === 'darwin.test.mjs'
        ? 'probe'
        : t.file === 'gate-session.test.mjs' && t.line > cutoff
          ? 'added'
          : 'existing'
  }
  for (const [group, count] of Object.entries({ existing: 48, added: 4, probe: 8 }))
    if (results.filter((t) => t.group === group).length !== count) throw Error('Missing test in ' + group)
  if (Number(results.some((t) => t.status === 'fail')) !== proc.status)
    throw Error('Exit status disagrees with results')
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 4 })
  return { arm, elapsed: Date.now() - start, results }
}

export function replay(repo, repeats, patched) {
  const root = fs.mkdtempSync(join(os.tmpdir(), 'darwin-'))
  try {
    snapshot(repo, root)
    const cutoff = fs
      .readFileSync(join(root, 'overrides/gate-session.test.mjs'), 'utf8')
      .trimEnd()
      .split('\n').length
    const hashes = Object.fromEntries(
      ['A', 'B'].map((a) => [
        a,
        Object.fromEntries(
          changes.map((f) => [
            f,
            hash(fs.readFileSync(join(root, a === 'A' ? 'overrides' : 'sample/beta/scripts', f))),
          ]),
        ),
      ]),
    )
    const data = {
      title: 'Delad Git-rot' + (patched ? ' · testpatch' : ''),
      A,
      B,
      hashes,
      probe: hash(read('probes.fixture')),
      seedPatch: patched ? hash(read('seed-time.patch')) : null,
      node: process.version,
      platform: os.platform() + ' ' + os.arch(),
      started: new Date().toISOString(),
      repeats,
      runs: [],
    }
    for (let round = 1; round <= repeats; round++) {
      for (const arm of round % 2 ? ['A', 'B'] : ['B', 'A']) {
        const run = invoke(root, arm, patched, cutoff)
        data.runs.push({ round, ...run })
        console.log('Round', round, arm, run.results.filter((t) => t.status === 'pass').length + '/60')
      }
    }
    compare(data)
    return data
  } finally {
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 })
  }
}
