import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { checkRemote } from '../agents/campaign.mjs'
import { digest, git, target } from '../agents/history.mjs'
import { snapshot } from './runner.mjs'
import { observe, compare, training } from './trial.mjs'
import { catalog, validateDesign } from './protocol.mjs'

export function repeatExperiment(repo, reportFile, experimentFile) {
  const report = JSON.parse(readFileSync(reportFile, 'utf8'))
  const { base, head } = report
  const d = validateDesign(JSON.parse(readFileSync(experimentFile, 'utf8')))
  if (
    report.target !== target ||
    report.job !== 'discovery' ||
    ![head, base].every((v) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v)) ||
    digest(JSON.stringify(d)) !== report.experiment?.seal
  )
    throw Error('Mismatched experiment or commits')
  checkRemote(repo)
  if (
    git(repo, 'rev-parse', head + '^') !== base ||
    digest(git(repo, 'diff', '--no-ext-diff', base, head) + '\n') !== report.checks.sha256
  )
    throw Error('Patch mismatch')
  const tmp = mkdtempSync(join(tmpdir(), 'darwin-repeat-'))
  try {
    function tree(sha) {
      const work = join(tmp, 'checkout'),
        dir = join(tmp, sha)
      git(repo, 'worktree', 'add', '--detach', work, sha)
      try {
        catalog(work)
        snapshot(work, dir)
      } finally {
        git(repo, 'worktree', 'remove', '--force', work)
      }
      return dir
    }
    const a = tree(base),
      b = tree(head)
    const original = observe(a, d)
    training(d.cases, original, observe(a, d))
    const result = compare(d.cases, original, observe(b, d), observe(b, d), observe(a, d))
    if (JSON.stringify(result.outcomes) !== JSON.stringify(report.experiment.outcomes))
      throw Error('Could not reproduce reported results')
    return result
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
