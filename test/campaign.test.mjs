import test from 'node:test'
import assert from 'node:assert/strict'
import { join, resolve, delimiter } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { selection, clientEnv, acceptsSession } from '../src/agents/clients.mjs'
import {
  tasks,
  alternate,
  git,
  mutate,
  testCode,
  parsePair,
  script,
  repoName,
  target,
} from '../src/agents/history.mjs'
import { plan, checkRemote } from '../src/agents/campaign.mjs'
import { localRunner } from '../src/agents/local.mjs'
import { replayPair } from '../src/agents/checks.mjs'

const project = resolve(import.meta.dirname, '..')
const fixture = JSON.parse(readFileSync(join(project, 'web/data/campaign.json')))
function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'darwin test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function repo(t) {
  const dir = folder(t)
  git(dir, 'init', '--quiet')
  git(dir, 'remote', 'add', 'origin', 'https://github.com/' + repoName + '.git')
  return dir
}
test('campaign only targets beta in the expected repository, including push URL', (t) => {
  const dir = repo(t)
  assert.equal(target, 'agent/beta-skeleton')
  checkRemote(dir)
  git(dir, 'remote', 'set-url', '--push', 'origin', 'https://example.com/sockulags/agent-os.git')
  assert.throws(() => checkRemote(dir), /origin/)
  git(dir, 'remote', 'set-url', '--push', 'origin', 'git@github.com:sockulags/agent-os.git')
  checkRemote(dir)
  git(dir, 'remote', 'set-url', '--add', '--push', 'origin', 'https://example.com/other.git')
  assert.throws(() => checkRemote(dir), /origin/)
})
test('new trials prefer unused language pairs, and stop if both are covered', () => {
  const base = fixture.base
  const initial = plan('', [], base, { pr: true })
  assert.equal(initial.tasks, tasks)
  assert.equal(initial.branch, fixture.branch)
  assert.equal(plan('', [fixture.branch], base, { pr: true }).tasks, alternate)
  assert.equal(plan(tasks[0].name, [], base, {}).tasks, alternate)
  assert.throws(() => plan(tasks[0].name + alternate[1].name, [], base, {}))
  assert.throws(() => plan('', [initial.branch], base, { pr: true, answers: 'external' }))
})
test('historical output is strict data and mutations must still apply', () => {
  for (const [index, task] of tasks.entries()) {
    const valid = fixture.tasks[index].results[0].pair
    assert.deepEqual(parsePair(JSON.stringify(valid), task), valid)
    for (const obj of [
      { ...valid, code: 'bad' },
      { ...valid, negative: "'); process.exit() //" },
      { ...valid, positive: 'yes' },
      null,
      {},
      [],
      { ...valid, negative: 'a'.repeat(131) },
    ]) {
      assert.throws(() => parsePair(JSON.stringify(obj), task))
    }
    const source = task.remove + '\\nexport function nearDecision('
    assert(!mutate(source, task).includes(task.remove))
    assert.throws(() => mutate('unrelated source', task))
    assert.throws(() => mutate('export function nearDecision(' + task.remove, task))
    assert(testCode([{ task, pair: valid }]).includes(task.name))
  }
})
test('verification requires wrong historical negative and both fixed and beta controls', (t) => {
  const work = folder(t),
    home = folder(t)
  const task = tasks[0]
  const pair = fixture.tasks[0].results[0].pair
  const before = "export function userDecision(){return {field:'close'}}"
  const fixed = "export function userDecision(text){return text.startsWith('Stop')?{field:'close'}:null}"
  mkdirSync(join(work, 'experimental/agent-os-beta/scripts'), { recursive: true })
  writeFileSync(join(work, script), fixed)
  assert.equal(replayPair(work, home, task, pair, { before, fixed }).verified, true)
  assert.equal(replayPair(work, home, task, pair, { before: fixed, fixed }).verified, false)
  writeFileSync(join(work, script), before)
  assert.equal(replayPair(work, home, task, pair, { before, fixed }).verified, false)
})
test('native sessions only, no ambient provider secrets', () => {
  assert.deepEqual(selection(), ['codex', 'claude', 'gemini'])
  for (const arg of ['codex,', 'claude,claude', 'unknown', 'codex --help'])
    assert.throws(() => selection(arg))
  assert(acceptsSession('codex', 'Logged in using ChatGPT'))
  assert(!acceptsSession('codex', 'Logged in using an API key'))
  assert(!acceptsSession('claude', { loggedIn: true, authMethod: 'api_key' }))
  assert(!acceptsSession('gemini', { security: { auth: { selectedType: 'gemini-api-key' } } }))
  const env = clientEnv({
    PATH: 'ok',
    OPENAI_API_KEY: 'secret',
    GH_TOKEN: 'secret',
    ANTHROPIC_API_KEY: 'secret',
    GOOGLE_API_KEY: 'secret',
    GEMINI_API_KEY: 'secret',
    NODE_OPTIONS: 'secret',
  })
  assert(!JSON.stringify(env).includes('secret'))
})
test(
  'CLI contracts on temporary stand-ins for all three clients',
  { skip: process.platform === 'win32' },
  (t) => {
    const home = folder(t)
    mkdirSync(join(home, '.gemini'))
    writeFileSync(
      join(home, '.gemini/settings.json'),
      JSON.stringify({ security: { auth: { selectedType: 'oauth-personal' } } }),
    )
    for (const id of selection()) {
      writeFileSync(
        join(home, id),
        `#!/usr/bin/env node
const fs=require('node:fs'),args=process.argv.slice(2)
if(process.env.GH_TOKEN||process.env.OPENAI_API_KEY||process.env.ANTHROPIC_API_KEY||process.env.GEMINI_API_KEY)process.exit(4)
if(args[0]==='--version')console.log('1.2.3')
else if(args[0]==='login')console.error('Logged in using ChatGPT')
else if(args[0]==='auth')console.log('{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty"}')
else{
 const data=fs.readFileSync(0,'utf8')
 if(!data.includes('DARWIN_READY'))process.exit(2)
 if('${id}'==='codex'&&args.includes('read-only'))fs.writeFileSync(args[args.indexOf('-o')+1],'DARWIN_READY')
 else if('${id}'==='claude'&&args.includes('--strict-mcp-config')&&args[args.indexOf('--tools')+1]==='')console.log('{"result":"DARWIN_READY","is_error":false}')
 else if('${id}'==='gemini'&&args.includes('plan'))console.log('{"response":"DARWIN_READY"}')
 else process.exit(3)
}
`,
        { mode: 0o700 },
      )
    }
    const p = spawnSync(process.execPath, ['darwin.mjs', 'doctor', '--live'], {
      cwd: project,
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: home,
        PATH: home + delimiter + process.env.PATH,
        GH_TOKEN: 'sentinel',
        OPENAI_API_KEY: 'sentinel',
        ANTHROPIC_API_KEY: 'sentinel',
        GEMINI_API_KEY: 'sentinel',
      },
    })
    assert.equal(p.status, 0, p.stderr + p.stdout)
    assert.deepEqual(
      JSON.parse(p.stdout).map((c) => c.state),
      ['ready', 'ready', 'ready'],
    )
  },
)
test('local control rejects cross-origin requests, bad tokens, paths and arbitrary providers', async (t) => {
  let handle
  const server = createServer((req, res) => handle(req, res))
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const port = server.address().port
  handle = localRunner(repo(t), port, join(project, 'darwin.mjs'))
  const url = 'http://127.0.0.1:' + port
  const { token } = await (await fetch(url + '/api/state')).json()
  const send = async (data, origin = url, key = token) =>
    (
      await fetch(url + '/api/run', {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'x-darwin': key },
        body: JSON.stringify(data),
      })
    ).status
  const payload = { providers: 'codex', pr: false }
  assert.equal(await send(payload, 'https://example.com'), 403)
  assert.equal(await send(payload, url, 'wrong'), 403)
  assert.equal(await send({ ...payload, dir: '/tmp' }), 400)
  assert.equal(await send({ ...payload, providers: 'malformed' }), 400)
  assert.equal(await send({ ...payload, pr: 'true' }), 400)
})
