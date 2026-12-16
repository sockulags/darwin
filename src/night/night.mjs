import { queueIdeas, learnFailure } from '../discovery/memory.mjs'
import { discover } from '../discovery/trial.mjs'
import { Abstain, Pause } from '../discovery/protocol.mjs'
import { slot, takeSlot } from './schedule.mjs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, statSync, renameSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { git, target, script, digest } from '../agents/history.mjs'
import { checkRemote } from '../agents/campaign.mjs'
import { selection, doctor } from '../agents/clients.mjs'
import { store, collect, researchIdeas, init, read, write } from './learn.mjs'
import { explore, proposals, testFile } from './grammar.mjs'
import { policies, evaluatePolicy } from './policy.mjs'
import { comments, inspect, prior, publish, stage, tip, previousProof } from './publish.mjs'

const options = {
  pr: { type: 'boolean' },
  exchange: { type: 'string' },
  github: { type: 'boolean' },
  providers: { type: 'string' },
  at: { type: 'string', default: '02:00' },
  zone: { type: 'string', default: 'Europe/Stockholm' },
}
export function lock(dir) {
  init(dir)
  const file = join(dir, 'running.json')
  const id = randomUUID()
  const claim = () =>
    writeFileSync(file, JSON.stringify({ id, pid: process.pid }), { flag: 'wx', mode: 0o600 })
  try {
    claim()
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    const owner = read(dir, 'running.json', {})
    let alive = true
    try {
      process.kill(owner.pid, 0)
    } catch (e) {
      if (e.code === 'ESRCH') alive = false
    }
    if (alive || Date.now() - statSync(file).mtimeMs < 60000)
      throw Error('A night run already owns the queue')
    renameSync(file, file + '.stale-' + id)
    claim()
  }
  return () => {
    if (read(dir, 'running.json', {}).id === id) rmSync(file)
  }
}

export function rank(signals) {
  const c = signals.counts
  const queue = Object.keys(policies)
    .filter((k) => c[k] >= 2)
    .map((job) => ({ job, weight: c[job] }))
  queue.push({ job: 'reminders', weight: 1 + c.acceptance + c.scope + c.closure })
  return queue.sort((a, b) => b.weight - a.weight)
}
export function fingerprint(job, source, providers, signals) {
  return digest(
    JSON.stringify([
      job,
      source.replaceAll('\r\n', '\n'),
      job === 'reminders' ? 'grammar-v1' : [policies[job], providers, Math.floor(signals.counts[job] / 2)],
    ]),
  )
}

export async function research(repo, settings, dir = store()) {
  const release = lock(dir)
  const started = new Date().toISOString()
  const key = started.replaceAll(':', '-') + '-' + randomUUID().slice(0, 6)
  const out = join(dir, 'reports', key)
  const report = {
    schema: 'darwin-night/v1',
    key,
    started,
    target,
    publish: !!settings.pr,
    attempts: [],
    requests: 0,
  }
  const update = (step) => {
    report.step = step
    write(out, 'report.json', report)
    write(dir, 'latest.json', report)
    console.log(step)
  }
  const done = (status) => {
    report.finished = new Date().toISOString()
    update(status)
    console.log('Report', join(out, 'report.json'))
    if (report.url) console.log(report.url)
    return report
  }
  let added = false,
    work,
    tmp
  try {
    checkRemote(repo)
    const providers = settings.providers ? selection(settings.providers) : []
    if (providers.length === 1) throw Error('Use at least two clients for independent policy trials')
    update('learn')
    if (settings.exchange && settings.providers) throw Error('Use either --exchange or --providers')
    const feedback = settings.github ? comments(repo) : []
    const signals = collect(dir, feedback)
    const open = researchIdeas(dir, feedback)
    report.signals = signals
    const memory = read(dir, 'memory.json', {})
    const queue = rank(signals)
    report.ideas = open.length
    report.queue = queue
    update('fetch')
    git(repo, 'fetch', '--no-tags', 'origin', 'refs/heads/' + target)
    const base = git(repo, 'rev-parse', 'FETCH_HEAD')
    if (tip(repo, target) !== base) throw Error('Beta changed during fetch')
    report.base = base
    const entries = queueIdeas(open, base, memory, settings.pr)
    if (entries.length) queue.unshift({ job: 'discovery', weight: entries[0].signal.count })
    tmp = mkdtempSync(join(tmpdir(), 'darwin-night-'))
    work = join(tmp, 'checkout')
    const home = join(tmp, 'home')
    init(home)
    git(repo, 'worktree', 'add', '--detach', work, base)
    added = true
    let checked,
      waiting = false
    for (const { job } of queue) {
      const discovery = job === 'discovery'
      const signal = discovery ? entries[0].signal : null
      const grammar = job === 'reminders'
      const file = discovery ? null : grammar ? script : policies[job].file
      const source = discovery ? signal.id : readFileSync(join(work, file), 'utf8')
      const attempt = { job }
      report.attempts.push(attempt)
      if (
        !discovery &&
        (grammar
          ? !proposals(source).length || existsSync(join(work, testFile))
          : !source.includes(policies[job].anchor))
      ) {
        attempt.status = 'covered'
        continue
      }
      const fingerprintKey = discovery ? entries[0].key : fingerprint(job, source, providers, signals)
      const branch = 'agent/darwin-night-' + job + '-' + digest(source.replaceAll('\r\n', '\n')).slice(0, 12)
      if (settings.pr) {
        const previous = prior(work, branch)
        if (previous) {
          if (discovery) {
            memory['published-' + signal.id] = previous.number
            write(dir, 'memory.json', memory)
          }
          attempt.status = 'existing'
          attempt.url = 'https://github.com/sockulags/agent-os/pull/' + previous.number
          attempt.head = previous.head.sha
          attempt.base = base
          attempt.branch = branch
          // Never apply old verification to a new push on a branch with the same name.
          const saved = read(join(dir, 'published'), branch.split('/')[1] + '.json', null)
          const status = previousProof(previous, saved, base)
          if (status) attempt.ci = status
          else await inspect(work, previous.number, attempt, false)
          continue
        }
        if (tip(work, branch)) {
          attempt.status = 'branch-exists'
          waiting = true
          continue
        }
      }
      if (memory[fingerprintKey] === 'rejected' || (!settings.pr && memory[fingerprintKey] === 'measured')) {
        attempt.status = 'already-tested'
        continue
      }
      if (!grammar && !(discovery && settings.exchange)) {
        if (!providers.length) {
          attempt.status = 'needs-clients'
          waiting = true
          continue
        }
        checked ??= await doctor(providers)
        report.clients = checked
        if (checked.some((c) => c.state !== 'session')) {
          attempt.status = 'needs-login'
          waiting = true
          continue
        }
        if (report.requests) {
          attempt.status = 'budget'
          continue
        }
      }
      update('search-' + job)
      let trial
      if (discovery) {
        try {
          trial = await discover({
            work,
            tmp,
            dir,
            out,
            signal,
            base,
            lessons: entries[0].lessons,
            exchange: settings.exchange && resolve(settings.exchange),
            providers,
            update,
            request(role) {
              report.requests++
              update(role)
            },
            record(partial) {
              report.discovery = partial
            },
          })
        } catch (e) {
          if (e instanceof Pause) {
            console.log(e.message)
            attempt.status = 'awaiting'
            return done('awaiting')
          }
          if (!(e instanceof Abstain)) throw e
          attempt.status = 'rejected'
          attempt.reason = e.message
          learnFailure(memory, entries[0], report, e.message)
          write(dir, 'memory.json', memory)
          return done('rejected')
        }
      } else
        trial = grammar
          ? explore(work, home, source)
          : await evaluatePolicy(job, source, providers, (step) => {
              report.requests++
              update(step)
            })
      if (!trial?.files) {
        attempt.status = 'rejected'
        if (trial) attempt.stats = trial.result
        memory[fingerprintKey] = 'rejected'
        write(dir, 'memory.json', memory)
        continue
      }
      delete report.discovery
      report.experiment = trial.result
      report.job = job
      report.branch = branch
      const { patch, ...checks } = discovery ? trial.checks : stage(work, home, job, trial.files, update)
      report.checks = checks
      writeFileSync(join(out, 'candidate.patch'), patch, { mode: 0o600, flag: 'wx' })
      if (tip(work, target) !== base) throw Error('Base moved during verification')
      attempt.status = 'verified'
      if (!settings.pr) {
        memory[fingerprintKey] = 'measured'
        write(dir, 'memory.json', memory)
        return done('verified-local')
      }
      const number = publish(work, out, report, update)
      write(join(dir, 'published'), branch.split('/')[1] + '.json', {
        base,
        head: report.head,
        sha256: checks.sha256,
      })
      if (discovery) {
        memory['published-' + signal.id] = number
        write(dir, 'memory.json', memory)
      }
      await inspect(work, number, report)
      return done(report.ci)
    }
    return done(waiting ? 'waiting' : 'idle')
  } catch (e) {
    report.blockedAt = report.step ?? 'startup'
    done('blocked')
    throw e
  } finally {
    try {
      if (added) git(repo, 'worktree', 'remove', '--force', work)
    } finally {
      if (tmp) rmSync(tmp, { recursive: true, force: true })
      release()
    }
  }
}

export async function night(cmd, folder, args) {
  if (!folder) throw Error('Provide a full agent-os clone')
  const settings = parseArgs({ args, options }).values
  const repo = resolve(folder)
  checkRemote(repo)
  if (cmd === 'night') {
    const report = await research(repo, settings)
    if (report.step === 'awaiting') process.exitCode = 2
    else if (!['verified-local', 'idle', 'ready', 'rejected'].includes(report.step)) process.exitCode = 1
    return
  }
  if (settings.exchange) throw Error('Use --exchange with night only')
  if (settings.providers && selection(settings.providers).length < 2)
    throw Error('Select two or three clients')
  const dir = store()
  console.log('Schedule', settings.at, settings.zone, 'Ctrl+C to stop')
  for (;;) {
    const moment = slot(new Date(), settings.at, settings.zone)
    write(dir, 'watch.json', {
      pid: process.pid,
      at: settings.at,
      zone: settings.zone,
      pr: !!settings.pr,
      heartbeat: new Date().toISOString(),
    })
    if (takeSlot(dir, settings)) {
      try {
        const result = await research(repo, settings, dir)
        write(dir, 'clock.json', { day: moment.day, step: result.step })
      } catch (e) {
        console.error('Night run blocked:', e.message)
        write(dir, 'clock.json', { day: moment.day, step: 'blocked' })
      }
    }
    await delay(60000)
  }
}
