#!/usr/bin/env node
import { createServer } from 'node:http'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve, extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { prepare, collect, unblind } from './src/blind.mjs'
import { evaluate, readSpec } from './src/engine.mjs'
import { replay } from './src/replay.mjs'
import { decision } from './web/pairs.mjs'

function serve(port) {
  const types = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port')
  createServer((req, res) => {
    const url = req.url.split('?')[0]
    const path = url === '/' ? 'index.html' : url.slice(1)
    if (['GET', 'HEAD'].includes(req.method) && /^(data\/)?[a-z0-9-]+\.(html|css|mjs|json|svg)$/.test(path)) {
      try {
        const file = readFileSync(join(import.meta.dirname, 'web', path))
        res.writeHead(200, {
          'Content-Type': types[extname(path)] + '; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        return res.end(file)
      } catch {}
    }
    res.writeHead(404).end()
  }).listen(port, '127.0.0.1', () => console.log('Darwin http://127.0.0.1:' + port))
}

function main([cmd, file, ...args]) {
  if (!cmd || ['help', '--help', '-h'].includes(cmd))
    return console.log(`Darwin · Node 24+
  serve [port]                         Explore experiments on localhost
  run PLAN.json                        Evaluate the proposed settings
  search PLAN.json                     Try one change at a time, then check holdout
  replay AGENT_OS_REPO [--seed-patch]  Reproduce PR #66 using local Git history
  prepare STUDY.json FOLDER            Create separate agent folders
  collect FOLDER                       Prepare an anonymous review packet
  unblind FOLDER SCORES.json           Reveal versions after grading
  inspect RUNS.json                    Validate and print a decision
  run, search, replay accept --rounds N and --out FOLDER.
  Use only trusted drivers. They run with your local privileges.`)
  if (cmd === 'prepare' && file && args.length === 1) return prepare(file, args[0])
  if (cmd === 'collect' && file && !args.length) return collect(file)
  if (cmd === 'unblind' && file && args.length === 1) {
    unblind(file, args[0])
    return console.log('Import', join(file, 'blind.json'))
  }
  if (cmd === 'serve' && !args.length) return serve(Number(file ?? 4173))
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
  main(process.argv.slice(2))
} catch (e) {
  console.error('Darwin:', e.message)
  process.exitCode = 1
}
