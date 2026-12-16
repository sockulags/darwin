import { join } from 'node:path'
import { writeFileSync, readdirSync, existsSync } from 'node:fs'
import { init, read, write, collect, store, researchIdeas } from './learn.mjs'
import { selection } from '../agents/clients.mjs'

export function slot(now, at, zone) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(at)) throw Error('Use HH:MM')
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now)
  const { year, month, day, hour, minute } = Object.fromEntries(parts.map((p) => [p.type, p.value]))
  const [h, m] = at.split(':').map(Number)
  const elapsed = (Number(hour) - h) * 60 + Number(minute) - m
  // Catch up on wake, but do not spend a night's budget during the workday.
  return { day: [year, month, day].join('-'), due: elapsed >= 0 && elapsed < 240 }
}

export function takeSlot(dir, settings, now = new Date()) {
  const { day, due } = slot(now, settings.at, settings.zone)
  if (!due || existsSync(join(dir, 'running.json'))) return false
  init(join(dir, 'calendar'))
  try {
    writeFileSync(join(dir, 'calendar', day), now.toISOString(), { flag: 'wx', mode: 0o600 })
    return true
  } catch (e) {
    if (e.code === 'EEXIST') return false
    throw e
  }
}
export function webSettings(input) {
  if (
    typeof input?.pr !== 'boolean' ||
    typeof input.providers !== 'string' ||
    typeof input.enabled !== 'boolean' ||
    typeof input.at !== 'string' ||
    Object.keys(input).length !== 4
  )
    throw Error('Invalid settings')
  const zone = 'Europe/Stockholm'
  slot(new Date(), input.at, zone)
  const ids = input.providers ? selection(input.providers) : []
  if (ids.length === 1) throw Error('Select at least two clients')
  return { zone, at: input.at, enabled: input.enabled, providers: ids.join(','), pr: input.pr }
}
export function getSettings(dir) {
  const settings = read(dir, 'schedule.json', { enabled: false, pr: false, providers: '', at: '02:00' })
  return webSettings(settings)
}
export function saveSettings(dir, input) {
  const { zone, ...settings } = webSettings(input)
  write(dir, 'schedule.json', settings)
  return settings
}
export function dashboard(dir = store()) {
  const home = join(dir, 'reports')
  const reports = existsSync(home)
    ? readdirSync(home)
        .filter((n) => /^\d{4}-\d\d-\d\dT[\d.-]+Z-[a-f0-9]{6}$/.test(n))
        .sort()
        .reverse()
        .slice(0, 12)
        .map((key) => read(join(home, key), 'report.json', null))
        .filter(Boolean)
    : []
  const watch = read(dir, 'watch.json', {})
  let running = false
  if (Number.isInteger(watch.pid) && watch.pid > 0 && Date.now() - Date.parse(watch.heartbeat) < 125000) {
    try {
      process.kill(watch.pid, 0)
      running = true
    } catch {}
  }
  return {
    reports,
    signals: collect(dir),
    ideas: researchIdeas(dir).length,
    schedule: getSettings(dir),
    watch: running ? watch : null,
  }
}
