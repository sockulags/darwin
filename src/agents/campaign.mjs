import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { parseArgs } from 'node:util'
import { randomUUID } from 'node:crypto'
import {
  git,
  target,
  repoName,
  history,
  tasks as standard,
  alternate,
  digest,
  parsePair,
  suite,
} from './history.mjs'
import { verify, replayPair } from './checks.mjs'
import { selection, doctor, ask } from './clients.mjs'

const options = {
  reverse: { type: 'boolean' },
  providers: { type: 'string' },
  answers: { type: 'string' },
  out: { type: 'string' },
  pr: { type: 'boolean' },
}
const allowed = (url) =>
  /^(https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)sockulags\/agent-os(?:\.git)?$/i.test(
    url,
  )
export function checkRemote(repo) {
  for (const flag of [[], ['--push']])
    if (!allowed(git(repo, 'remote', 'get-url', ...flag, '--all', 'origin')))
      throw Error('Use an unmodified github.com/sockulags/agent-os origin for fetch and push')
}
function remote(repo, branch) {
  return git(repo, 'ls-remote', '--heads', 'origin', 'refs/heads/' + branch).split(/\s/)[0]
}
function github(repo, ...args) {
  return execFileSync('gh', [...args], {
    cwd: repo,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60000,
  }).trim()
}
export function plan(existing, branches, base, options) {
  const groups = options.reverse ? [alternate] : options.answers ? [standard] : [standard, alternate]
  for (const tasks of groups) {
    const prefix = 'agent/darwin-user-decisions-' + (tasks === alternate ? 'reverse-' : '')
    const branch = prefix + base.slice(0, 10)
    if (tasks.some((task) => existing.includes(task.name))) continue
    if (
      options.pr &&
      branches.some((ref) => ref.startsWith(prefix) && /^[a-f0-9]{10}$/.test(ref.slice(prefix.length)))
    )
      continue
    return { tasks, branch }
  }
  throw Error('No unused test pair remains. Check the beta tests and existing Darwin branches.')
}
function publish(work, data, patch, out, save) {
  const branch = data.proposedBranch
  const { baseline, candidate, mutations } = data.checks
  checkRemote(work)
  if (remote(work, target) !== data.base || git(work, 'rev-parse', 'HEAD') !== data.base)
    throw Error('Beta moved. Run a fresh verification.')
  if (remote(work, branch))
    throw Error('A branch already exists for this experiment on this commit: ' + branch)
  github(work, 'repo', 'view', repoName, '--json', 'nameWithOwner')
  git(work, 'add', '--', suite)
  if (git(work, 'diff', '--cached', '--no-ext-diff') + '\n' !== patch)
    throw Error('Staged diff no longer matches evidence')
  git(work, 'commit', '-m', 'Cover direct and embedded stop and cancellation requests')
  data.head = git(work, 'rev-parse', 'HEAD')
  if (
    git(work, 'rev-parse', 'HEAD^') !== data.base ||
    git(work, 'diff', '--no-ext-diff', data.base, data.head) + '\n' !== patch
  )
    throw Error('Committed diff no longer matches evidence')
  const body = [
    '## Scope',
    '',
    'Adds two regression tests for user decisions. No runtime or release files change.',
    'Each pair contrasts an embedded instruction with an explicit request. Both negatives triggered an unintended decision on the parent of the historical fix.',
    '',
    ...data.tasks.map(
      (t) =>
        '- #' +
        t.pr +
        ' · ' +
        t.before.slice(0, 10) +
        ' → ' +
        t.fix.slice(0, 10) +
        ' · ' +
        t.results.length +
        ' pair(s) replayed against both revisions and beta.',
    ),
    '',
    '## Verification',
    '',
    '- Base ' +
      data.base +
      '. Full beta script suite passed with ' +
      baseline +
      ' tests before and ' +
      candidate +
      ' after.',
    '- Contract lint and git diff --check passed.',
    ...mutations.map(
      (m) =>
        '- Temporarily remove ' +
        '“' +
        m.phrase +
        '”' +
        '. All ' +
        m.unchangedPassed +
        ' existing tests in user-decisions.test.mjs still passed. The added test failed as expected. The mutation was reverted.',
    ),
    '',
    'The two new tests protect command recognition. This measures regression coverage, not a change in user-facing behavior. Please review the examples and require green repository checks on this head before merging.',
  ].join('\n')
  const file = join(out, 'pr.md')
  writeFileSync(file, body, { flag: 'wx' })
  if (remote(work, target) !== data.base) throw Error('Beta moved before push')
  // An empty expected value creates a new ref only. Never replace a remote branch.
  git(work, 'push', '--force-with-lease=refs/heads/' + branch + ':', 'origin', 'HEAD:refs/heads/' + branch)
  data.branch = branch
  save('pushed')
  if (remote(work, branch) !== data.head || remote(work, target) !== data.base)
    throw Error('Remote changed before PR creation')
  data.url = github(
    work,
    'pr',
    'create',
    '--repo',
    repoName,
    '--base',
    target,
    '--head',
    branch,
    '--draft',
    '--title',
    'Cover direct and embedded stop and cancellation requests',
    '--body-file',
    file,
  )
  if (!/^https:\/\/github\.com\/sockulags\/agent-os\/pull\/\d+$/.test(data.url))
    throw Error('Check gh pr list for ' + branch)
}

export async function campaign(folder, args) {
  if (!folder) throw Error('Supply the path to a full agent-os clone')
  const { values: v } = parseArgs({ args, options })
  if (v.answers && v.providers) throw Error('Saved answers and live providers cannot be mixed')
  const repo = resolve(folder)
  const ids = v.answers ? readdirSync(v.answers).sort() : selection(v.providers)
  if (!ids.length || ids.length > 12 || ids.some((id) => !/^\w[\w-]{0,40}$/.test(id)))
    throw Error('Invalid answer sets')
  const started = new Date().toISOString()
  const out = resolve(v.out ?? join('.darwin', started.replaceAll(':', '-') + '-' + randomUUID().slice(0, 6)))
  mkdirSync(out, { recursive: true, mode: 0o700 })
  const path = join(out, 'campaign.json')
  const data = {
    schema: 'darwin-campaign/v1',
    started,
    repo: repoName,
    target,
    source: v.answers ? 'saved' : 'cli',
    tasks: [],
  }
  writeFileSync(path, '{}', { flag: 'wx', mode: 0o600 })
  const save = (step) => {
    data.step = step
    writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
    console.log(step)
  }
  console.log('Report:', path)
  const dir = mkdtempSync(join(tmpdir(), 'darwin-check-')),
    work = join(dir, 'beta'),
    home = join(dir, 'home')
  let added = false
  try {
    checkRemote(repo)
    save('fetch')
    git(repo, 'fetch', '--no-tags', 'origin', 'refs/heads/' + target)
    data.base = git(repo, 'rev-parse', 'FETCH_HEAD')
    if (data.base !== remote(repo, target)) throw Error('Beta changed during fetch')
    const branches = v.pr
      ? git(repo, 'ls-remote', '--heads', 'origin', 'refs/heads/agent/darwin-user-decisions-*')
          .split(/\s+/)
          .map((s) => s.replace('refs/heads/', ''))
      : []
    const { tasks, branch } = plan(git(repo, 'show', data.base + ':' + suite), branches, data.base, v)
    data.proposedBranch = branch
    const inputs = tasks.map((task) => history(repo, task))
    if (!v.answers) {
      save('clients')
      data.clients = await doctor(ids)
      const blocked = data.clients.filter((c) => c.state !== 'session')
      if (blocked.length)
        throw Error('Check login with doctor --live for ' + blocked.map((c) => c.id).join(', '))
    }
    git(repo, 'worktree', 'add', '--detach', work, data.base)
    added = true
    mkdirSync(home)
    const chosen = []
    for (const [index, task] of tasks.entries()) {
      const input = inputs[index]
      const entry = {
        phrase: task.phrase,
        id: task.id,
        title: task.title,
        pr: task.pr,
        before: task.before,
        fix: task.fix,
        promptSHA256: digest(input.prompt),
        results: [],
      }
      data.tasks.push(entry)
      for (const id of ids) {
        save('request-' + id + '-' + task.id)
        const answer = v.answers
          ? readFileSync(join(v.answers, id, task.id + '.json'), 'utf8')
          : await ask(id, input.prompt)
        const pair = parsePair(answer, task)
        const replay = replayPair(work, home, task, pair, input)
        entry.results.push({ id, pair, ...replay })
        if (!replay.verified) throw Error('History replay rejected ' + id + ' on ' + task.id)
      }
      const best = [...entry.results].sort(
        (a, b) => JSON.stringify(a.pair).length - JSON.stringify(b.pair).length,
      )[0]
      entry.selected = best.id
      chosen.push({ task, pair: best.pair })
    }
    const { report, patch } = verify(work, home, chosen, save)
    data.checks = report
    data.testCode = patch
      .split('\n')
      .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
      .map((line) => line.slice(1))
      .join('\n')
      .trim()
    writeFileSync(join(out, 'candidate.patch'), patch, { flag: 'wx', mode: 0o600 })
    save('verified')
    if (v.pr) {
      save('publish')
      publish(work, data, patch, out, save)
      console.log(data.url)
    }
    data.finished = new Date().toISOString()
    save('complete')
  } catch (e) {
    data.stoppedAt = data.step
    save('blocked')
    throw e
  } finally {
    try {
      if (added) git(repo, 'worktree', 'remove', '--force', work)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}
