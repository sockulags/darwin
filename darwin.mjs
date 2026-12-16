#!/usr/bin/env node
import { repeatExperiment } from './src/discovery/repeat.mjs'
import { enqueue } from './src/discovery/signals.mjs'
import { configureProject } from './src/night/hooks.mjs'
import { night } from './src/night/night.mjs'
import { capture, record, store, topics } from './src/night/learn.mjs'
import { localRunner } from './src/agents/local.mjs'
import { campaign } from './src/agents/campaign.mjs'
import { selection, doctor } from './src/agents/clients.mjs'
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve, extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { prepare, collect, unblind } from './src/blind.mjs'
import { evaluate, readSpec } from './src/engine.mjs'
import { replay } from './src/replay.mjs'
import { decision } from './web/pairs.mjs'

function serve(port, repo) {
  const api = repo && localRunner(resolve(repo), port, import.meta.filename)
  const types = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml',
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port')
  const server = createServer((req, res) => {
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    )
    if (api && req.url.startsWith('/api/')) return api(req, res)
    const url = req.url.split('?')[0]
    const path = url === '/' ? 'index.html' : url.slice(1)
    if (
      ['GET', 'HEAD'].includes(req.method) &&
      /^(data\/)?[a-z0-9-]+\.(html|css|mjs|json|svg|woff2)$/.test(path)
    ) {
      try {
        const file = readFileSync(join(import.meta.dirname, 'web', path))
        res.writeHead(200, {
          'Content-Type': types[extname(path)] + '; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        return res.end(
          api && path === 'index.html'
            ? file.toString().replace('<head>', '<head><meta name="darwin-local" content="enabled">')
            : file,
        )
      } catch {}
    }
    res.writeHead(404).end()
  }).listen(port, '127.0.0.1', () => {
    console.log('Darwin http://127.0.0.1:' + port)
    if (api) server.on('close', api.schedule())
  })
}

async function main([cmd, file, ...args]) {
  if (!cmd || ['help', '--help', '-h'].includes(cmd))
    return console.log(`Darwin · Node 24+
  night AGENT_OS_REPO [--github] [--pr] [--providers codex,claude,gemini | --exchange FOLDER]
  repeat AGENT_OS_REPO REPORT.json EXPERIMENT.json  Repeat a sealed test against both commits
  watch AGENT_OS_REPO [--github] [--pr] [--providers LIST] [--at 02:00] [--zone Europe/Stockholm]
  connect PROJECT [--providers codex,claude,gemini] [--remove]
  idea [TEXT]                          Add a shareable research brief (default stdin)
  correct TOPIC                        Add one correction by category
  capture                              Read a user prompt event from stdin
  doctor [--live]                      Check local CLI sessions, optionally send a ping
  campaign AGENT_OS_REPO [--pr] [--reverse] Replay #61 + #62 and verify tests on beta
    [--providers codex,claude,gemini | --answers DIR] [--out DIR]
  serve [port] [--repo AGENT_OS_REPO]  Explore offline or enable local campaigns
  run PLAN.json                        Evaluate the proposed settings
  search PLAN.json                     Try one change at a time, then check holdout
  replay AGENT_OS_REPO [--seed-patch]  Reproduce PR #66 using local Git history
  prepare STUDY.json FOLDER            Create separate agent folders
  collect FOLDER                       Prepare an anonymous review packet
  unblind FOLDER SCORES.json           Reveal versions after grading
  inspect RUNS.json                    Validate and print a decision
  run, search, replay accept --rounds N and --out FOLDER.
  Use only trusted drivers. They run with your local privileges.`)
  if (cmd === 'connect') return configureProject(file, args, import.meta.filename)
  if (cmd === 'night' || cmd === 'watch') return night(cmd, file, args)
  if (cmd === 'repeat' && file && args.length === 2)
    return console.log(JSON.stringify(repeatExperiment(resolve(file), ...args), null, 2))
  if (cmd === 'idea' && !args.length)
    return console.log('Queued', enqueue(store(), file ?? readFileSync(0, 'utf8').trim()).slice(0, 12))
  if (cmd === 'correct' && topics.includes(file) && !args.length) return console.log(record(store(), file))
  if (cmd === 'capture') {
    try {
      capture(store(), JSON.parse(readFileSync(0, 'utf8')))
    } catch {}
    return console.log('{}')
  }
  if (cmd === 'campaign') return campaign(file, args)
  if (cmd === 'doctor' && (!file || file === '--live') && !args.length) {
    const status = await doctor(selection(), !!file)
    console.log(JSON.stringify(status, null, 2))
    if (status.some((item) => item.state !== (file ? 'ready' : 'session'))) process.exitCode = 1
    return
  }
  if (cmd === 'prepare' && file && args.length === 1) return prepare(file, args[0])
  if (cmd === 'collect' && file && !args.length) return collect(file)
  if (cmd === 'unblind' && file && args.length === 1) {
    unblind(file, args[0])
    return console.log('Import', join(file, 'blind.json'))
  }
  if (cmd === 'serve') {
    if (file === '--repo') {
      args.unshift(file)
      file = undefined
    }
    if (!args.length || (args.length === 2 && args[0] === '--repo'))
      return serve(Number(file ?? 4173), args[1])
  }
  if (cmd === 'inspect' && file && !args.length)
    return console.log(JSON.stringify(decision(JSON.parse(readFileSync(file))), null, 2))
  if (!file || !['run', 'search', 'replay'].includes(cmd)) throw Error('See node darwin.mjs --help')
  let repeats = 3,
    patched = false,
    out
  while (args.length) {
    const option = args.shift()
    if (option === '--rounds') repeats = Number(args.shift())
    else if (option === '--out' && args.length) out = resolve(args.shift())
    else if (option === '--seed-patch' && cmd === 'replay') patched = true
    else throw Error('Unknown or incomplete option ' + option)
  }
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 100) throw Error('Use 1–100 rounds')
  out ??= resolve('.darwin', new Date().toISOString().replaceAll(':', '-') + '-' + randomUUID().slice(0, 6))
  mkdirSync(out, { recursive: true })
  const dest = join(out, 'runs.json')
  const lock = join(out, 'started.json')
  writeFileSync(lock, JSON.stringify({ cmd, repeats, patched, started: new Date().toISOString() }), {
    flag: 'wx',
  })
  const result =
    cmd === 'replay'
      ? replay(resolve(file), repeats, patched)
      : evaluate(readSpec(file), repeats, cmd === 'search')
  writeFileSync(dest, JSON.stringify(result, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
  console.log(decision(result))
  if (result.search) console.log(result.search)
  console.log('Import in Darwin:', dest)
}
try {
  await main(process.argv.slice(2))
} catch (e) {
  console.error('Darwin:', e.message)
  process.exitCode = 1
}
