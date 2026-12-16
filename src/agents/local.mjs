import { enqueue } from '../discovery/signals.mjs'
import { store, record, topics } from '../night/learn.mjs'
import { dashboard, getSettings, takeSlot, saveSettings, webSettings } from '../night/schedule.mjs'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { selection, doctor } from './clients.mjs'
import { checkRemote } from './campaign.mjs'

export function localRunner(repo, port, cli) {
  checkRemote(repo)
  const token = randomUUID()
  const host = '127.0.0.1:' + port
  let current,
    active = false
  const dir = store()
  function startNight(settings) {
    active = true
    const args = [
      cli,
      'night',
      repo,
      ...(settings.pr ? ['--pr'] : []),
      ...(settings.providers ? ['--providers', settings.providers] : []),
    ]
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'inherit', 'inherit'] })
    child.once('error', () => {
      active = false
    })
    child.once('close', () => {
      active = false
    })
  }
  function checkTime() {
    try {
      const settings = getSettings(dir)
      if (!active && settings.enabled && takeSlot(dir, settings)) startNight(settings)
    } catch {
      console.error('Unable to read night schedule')
    }
  }
  const handle = async (req, res) => {
    const send = (status, body = {}) => {
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Cross-Origin-Resource-Policy': 'same-origin',
        'X-Content-Type-Options': 'nosniff',
      })
      res.end(JSON.stringify(body))
    }
    const origin = req.headers.origin
    if (req.headers.host !== host || (origin && origin !== 'http://' + host)) return send(403)
    if (req.method === 'GET' && req.url === '/api/night') {
      try {
        return send(200, { ...dashboard(dir), active })
      } catch {
        return send(500)
      }
    }
    if (req.method === 'GET' && req.url === '/api/state') {
      let run
      if (current)
        try {
          run = JSON.parse(readFileSync(join(current, 'campaign.json')))
        } catch {}
      return send(200, { token, active, run })
    }
    if (
      req.method !== 'POST' ||
      origin !== 'http://' + host ||
      req.headers['x-darwin'] !== token ||
      req.headers['content-type'] !== 'application/json'
    )
      return send(403)
    if (active) return send(409)
    let text = ''
    try {
      req.setEncoding('utf8')
      for await (const part of req) {
        text += part
        if (text.length > 2048) return send(413)
      }
      const payload = JSON.parse(text)
      if (active) return send(409)
      if (req.url === '/api/schedule') return send(200, saveSettings(dir, payload))
      if (req.url === '/api/night') {
        startNight(webSettings(payload))
        return send(202, { active })
      }
      if (req.url === '/api/idea' && Object.keys(payload).length === 1) {
        enqueue(dir, payload.brief)
        return send(200, { ok: true })
      }
      if (req.url === '/api/correct' && Object.keys(payload).length === 1 && topics.includes(payload.topic)) {
        record(dir, payload.topic)
        return send(200, { ok: true })
      }
      if (req.url === '/api/check') return send(200, await doctor(selection(), payload.live === true))
      if (
        req.url !== '/api/run' ||
        typeof payload.providers !== 'string' ||
        typeof payload.pr !== 'boolean' ||
        Object.keys(payload).length !== 2
      )
        return send(400)
      const ids = selection(payload.providers)
      current = resolve('.darwin', randomUUID())
      active = true
      const child = spawn(
        process.execPath,
        [
          cli,
          'campaign',
          repo,
          '--providers',
          ids.join(','),
          '--out',
          current,
          ...(payload.pr ? ['--pr'] : []),
        ],
        { stdio: ['ignore', 'inherit', 'inherit'] },
      )
      child.once('error', () => {
        active = false
      })
      child.once('close', () => {
        active = false
      })
      return send(202, { active })
    } catch {
      return send(400)
    }
  }
  handle.schedule = () => {
    checkTime()
    const timer = setInterval(checkTime, 60000)
    timer.unref()
    return () => clearInterval(timer)
  }
  return handle
}
