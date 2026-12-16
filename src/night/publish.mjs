import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { writeFileSync, readdirSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { git, target, repoName, root, script, digest } from '../agents/history.mjs'
import { run, tests } from '../agents/checks.mjs'
import { checkRemote } from '../agents/campaign.mjs'
import { testName, testFile, testText } from './grammar.mjs'
import { policies } from './policy.mjs'

const repoPath = 'repos/' + repoName
function gh(cwd, ...args) {
  try {
    return execFileSync('gh', args, {
      cwd,
      encoding: 'utf8',
      timeout: 60000,
      maxBuffer: 16000000,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  } catch {
    throw Error('GitHub operation failed. Check gh auth status and repository access.')
  }
}
function api(work, path) {
  return JSON.parse(gh(work, 'api', repoPath + path))
}
export const comments = (work) => [
  ...api(work, '/pulls/comments?sort=updated&direction=desc&per_page=100'),
  ...api(work, '/issues/comments?sort=updated&direction=desc&per_page=100'),
]
export const tip = (work, branch) =>
  git(work, 'ls-remote', '--heads', 'origin', 'refs/heads/' + branch).split(/\s/)[0]
export function prior(work, branch) {
  return api(work, '/pulls?state=all&head=sockulags:' + branch + '&base=' + target).find(
    (p) => p.head.ref === branch && p.head.repo?.full_name === repoName && p.base.ref === target,
  )
}

export function verdict(pr, runs, head, base) {
  if (
    pr.base?.ref !== target ||
    pr.base.sha !== base ||
    pr.head?.sha !== head ||
    pr.head.repo?.full_name !== repoName ||
    pr.base.repo?.full_name !== repoName
  )
    return 'stale'
  if (pr.merged_at) return 'merged'
  if (pr.state !== 'open') return 'closed'
  if (pr.mergeable === false) return 'conflict'
  const validate = runs
    .filter(
      (r) =>
        r.head_sha === head &&
        r.name === 'Validate' &&
        r.event === 'pull_request' &&
        r.head_branch === pr.head.ref,
    )
    .sort((a, b) => b.id - a.id)[0]
  if (!validate || validate.status !== 'completed') return 'pending'
  if (validate.conclusion !== 'success') return 'ci-failed'
  return pr.mergeable === true ? 'ready' : 'pending'
}
export function previousProof(previous, saved, base) {
  if (previous.state === 'closed') return previous.merged_at ? 'merged' : 'closed'
  if (!saved || saved.head !== previous.head.sha || saved.base !== base) return 'unverified'
}
export async function inspect(work, number, report, wait = true) {
  const limit = Date.now() + (wait ? 300000 : 0)
  do {
    const pr = api(work, '/pulls/' + number)
    const runs = api(work, '/actions/runs?head_sha=' + report.head).workflow_runs
    report.ci = verdict(pr, runs, report.head, report.base)
    if (report.ci !== 'pending' || Date.now() >= limit) break
    await delay(12000)
  } while (true)
  if (report.ci === 'ready') {
    const current = api(work, '/pulls/' + number)
    if (
      current.head.sha !== report.head ||
      current.base.sha !== report.base ||
      current.state !== 'open' ||
      current.mergeable !== true ||
      tip(work, target) !== report.base ||
      tip(work, report.branch) !== report.head
    )
      report.ci = 'stale'
  }
  return report.ci
}

export function stage(work, home, job, changes, update) {
  const allowed = job === 'reminders' ? [script, testFile] : [policies[job].file]
  if (Object.keys(changes).length !== allowed.length || !allowed.every((key) => Object.hasOwn(changes, key)))
    throw Error('Unexpected patch scope')
  if (job === 'reminders' && changes[testFile] !== testText) throw Error('Invalid regression test')
  const list = () =>
    readdirSync(join(work, root, 'scripts'))
      .filter((f) => f.endsWith('.test.mjs'))
      .map((f) => root + '/scripts/' + f)
  if (git(work, 'status', '--porcelain', '--untracked-files=all')) throw Error('Unclean checkout')
  update('baseline')
  const baseline = tests(work, home, list())
  if (job === 'reminders') {
    writeFileSync(join(work, testFile), testText, { flag: 'wx' })
    const red = run(work, home, ['--test', '--test-reporter=tap', testFile])
    if (
      red.status !== 1 ||
      !red.stdout.includes('not ok 1 - ' + testName) ||
      !red.stdout.includes('ERR_ASSERTION') ||
      !red.stdout.includes('Should we change the acceptance check')
    )
      throw Error('Expected failure was not observed on beta')
  }
  for (const file of allowed) writeFileSync(join(work, file), changes[file])
  update('candidate')
  const candidate = tests(work, home, list())
  if (candidate !== baseline + Number(job === 'reminders')) throw Error('Unstable suite')
  if (run(work, home, [root + '/scripts/lint-contract.mjs']).status !== 0) throw Error('Beta contract failed')
  if (run(work, home, ['scripts/validate-agent-os.mjs']).status !== 0)
    throw Error('Repository contract failed')
  git(work, 'add', '--', ...allowed)
  git(work, 'diff', '--cached', '--check')
  const names = git(work, 'diff', '--cached', '--name-only').split('\n').sort()
  if (
    names.join() !== allowed.sort().join() ||
    git(work, 'diff', '--name-only') ||
    git(work, 'ls-files', '--others', '--exclude-standard')
  )
    throw Error('Unexpected changes')
  for (const f of allowed)
    if (git(work, 'show', ':' + f) !== changes[f].replaceAll('\r\n', '\n').trimEnd())
      throw Error('Staged content changed')
  const patch = git(work, 'diff', '--cached', '--no-ext-diff') + '\n'
  return { patch, baseline, candidate, sha256: digest(patch) }
}
export function publish(work, dir, report, update) {
  const { job, branch, base, checks, experiment } = report
  const reminder = job === 'reminders'
  const discovery = job === 'discovery'
  const publicText = (text) =>
    text
      .replace(/[@<>`\[\]\\]/g, '')
      .replace(/#(?=\d)/g, 'number ')
      .replace(/https?:\/\/\S+/gi, '')
      .trim()
  const title = discovery
    ? publicText(experiment.title)
    : reminder
      ? 'Explain unrecorded changes to acceptance criteria in both languages'
      : policies[job].title
  const describe = (title, s) =>
    '- ' +
    title +
    ' ' +
    s.before +
    '/' +
    s.total +
    ' → ' +
    s.after +
    '/' +
    s.total +
    ' correct, ' +
    s.losses +
    ' regressions.'
  const body = [
    '## Change',
    '',
    ...(discovery
      ? [
          publicText(experiment.hypothesis),
          '',
          '## Reproduction',
          '',
          publicText(experiment.method),
          '',
          describe('Training cases', experiment.training),
          describe('Held-out cases', experiment.holdout),
          describe('Controls', experiment.controls),
          '',
          'The test was fixed before editing. The author saw only training results. Both trees produced stable results on replay.',
          '',
          ...experiment.outcomes.map(
            (c) =>
              '- ' + publicText(c.name) + ' (' + c.set + ', ' + (c.before ? 'pass' : 'fail') + ' → pass)',
          ),
          '',
          'Experiment SHA-256 `' + experiment.seal + '`.',
          '',
          'Independent review — ' + publicText(experiment.reason),
        ]
      : reminder
        ? [
            'Bring the no-decision reminder in line with the verbs and nouns already understood by the decision parser. A question about changing the acceptance check previously produced no guidance. The binding decision parser is unchanged.',
            '',
            'The new hook test failed on the original beta and passed after the change. It checks that the active run stays unchanged and unrelated code requests do not receive the reminder.',
            '',
            '## Observations',
            '',
            '- Compared ' +
              experiment.variants.length +
              ' vocabulary changes. Chose on the training set only.',
            describe('Held-out prompts on beta', experiment.holdout),
            describe('Replay of the reminder from #62 against the same prompts', experiment.history),
            describe('Independent example set', experiment.independent),
            '',
            'The independent examples include informal wording outside the command grammar. Remaining misses are counted above.',
          ]
        : [
            policies[job].summary,
            '',
            '## Observations',
            '',
            describe('Paired decisions on held-out tasks', experiment.holdout),
            '- ' +
              experiment.clients.length +
              ' client types, two repeats per arm. Every client had to improve with no new misses.',
            '',
            'This checks action selection in controlled exercises. It does not measure work completed in production.',
          ]),
    '',
    '## Checks',
    '',
    '- Base ' + base,
    discovery
      ? '- Repository tests passed before (' +
        checks.baseline +
        ') and after (' +
        checks.candidate +
        '). Identical skips in the isolated environment (' +
        checks.skipped +
        ').'
      : '- Full beta suite passed before (' + checks.baseline + ') and after (' + checks.candidate + ').',
    '- Beta contract, repository validator and staged diff passed.',
    '',
    'Review the exact head and require green repository checks before merging.',
  ].join('\n')
  writeFileSync(join(dir, 'proposal.md'), body, { flag: 'wx' })
  checkRemote(work)
  if (tip(work, target) !== base || tip(work, branch) || prior(work, branch))
    throw Error('Remote moved or proposal already exists')
  if (discovery) git(work, 'switch', '-c', branch)
  git(work, 'commit', '-m', title)
  report.head = git(work, 'rev-parse', 'HEAD')
  if (
    git(work, 'rev-parse', 'HEAD^') !== base ||
    digest(git(work, 'diff', '--no-ext-diff', base, report.head) + '\n') !== checks.sha256 ||
    tip(work, target) !== base
  )
    throw Error('Verified patch or base changed')
  git(work, 'push', '--force-with-lease=refs/heads/' + branch + ':', 'origin', 'HEAD:refs/heads/' + branch)
  update('pushed')
  if (tip(work, branch) !== report.head || tip(work, target) !== base)
    throw Error('Remote changed after push')
  const url = gh(
    work,
    'pr',
    'create',
    '--repo',
    repoName,
    '--draft',
    '--base',
    target,
    '--head',
    branch,
    '--title',
    title,
    '--body-file',
    join(dir, 'proposal.md'),
  )
  if (!/^https:\/\/github\.com\/sockulags\/agent-os\/pull\/\d+$/.test(url)) throw Error('Unexpected PR URL')
  report.url = url
  update('ci')
  return Number(url.split('/').pop())
}
