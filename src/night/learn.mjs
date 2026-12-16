import { enqueue, ideas } from '../discovery/signals.mjs'
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  existsSync,
  statSync,
  writeFileSync,
  renameSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { digest } from '../agents/history.mjs'

export const store = () => resolve(process.env.DARWIN_HOME || join(homedir(), '.darwin'), 'agent-os')
export const topics = ['acceptance', 'scope', 'closure', 'verification', 'lesson', 'regression', 'other']
const rules = {
  acceptance: /acceptan|acceptans|kriteri|ny kontroll|new check/i,
  scope:
    /scope|omfattning|målet|nytt mål|goal|avgräns|ändra bara|only change|wrong branch|fel (?:gren|bransch)/i,
  closure: /avslut|stäng|avbryt|stoppa|fortsätt|close|cancel|interrupt|keep working/i,
  regression: /regression|failing test|reproduc|rött test|återskapa|reproducera/i,
  verification: /verif|evidence|bevis|test|kontrollera|proof|check|skärmdump|screenshot/i,
  lesson: /lesson|mistake|learn|misstag|upprepa|igen|again|lärdom/i,
}
export function classify(text) {
  return Object.keys(rules).find((key) => rules[key].test(text)) ?? 'other'
}
export function init(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
}
export function write(dir, file, data) {
  init(dir)
  const tmp = join(dir, randomUUID() + '.tmp')
  writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
  renameSync(tmp, join(dir, file))
}
export function read(dir, name, otherwise) {
  try {
    return JSON.parse(readFileSync(join(dir, name), 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return otherwise
    throw e
  }
}
// Never persist the prompt, file path, raw session identifier or project name.
function mark(source, id, topic) {
  if (!topics.includes(topic)) throw Error('Unknown correction category')
  return { source, topic, key: digest(JSON.stringify([source, id, topic])) }
}
export function record(dir, topic, session = randomUUID(), source = 'manual') {
  init(dir)
  appendFileSync(join(dir, 'signals.jsonl'), JSON.stringify(mark(source, session, topic)) + '\n', {
    mode: 0o600,
  })
  return topic
}
const correction =
  /(?:^|[.!?]\s+)(?:nej\b|(?:jag )?(?:kan|kunde) inte\b|det (?:går|fungerar) inte\b|jag (?:menade|bad|sa|ville)|du (?:missade|glömde|skulle)|inte så\b|fel\b|no[,! ]|i (?:meant|asked|said|wanted|can't|couldn't|cannot)|you (?:forgot|missed|should have)|that's wrong|instead[, ])/iu
export function capture(dir, event) {
  if (
    !['UserPromptSubmit', 'BeforeAgent'].includes(event?.hook_event_name) ||
    event.agent_id ||
    event.agent_type ||
    event.tool_input ||
    event.tool_name ||
    (event.role && event.role !== 'user') ||
    typeof event.prompt !== 'string' ||
    !event.session_id
  )
    return
  const prompt = event.prompt.trim()
  if (!correction.test(prompt)) return
  enqueue(dir, prompt, 'hook', String(event.session_id))
  return record(dir, classify(prompt), String(event.session_id), 'hook')
}

function lines(file) {
  if (!existsSync(file)) return []
  if (statSync(file).size > 64 * 1024 * 1024) throw Error('Correction log exceeds 64 MiB')
  const rows = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    try {
      const row = JSON.parse(line)
      if (row && typeof row === 'object') rows.push(row)
    } catch {}
  }
  return rows
}
export function collect(
  dir,
  comments = [],
  log = process.env.AGENT_OS_BETA_LOG || join(homedir(), '.agent-os', 'runs.jsonl'),
) {
  const unique = new Map()
  function add(row) {
    unique.set(row.key, row)
  }
  for (const r of lines(join(dir, 'signals.jsonl'))) {
    if (['hook', 'manual'].includes(r.source) && topics.includes(r.topic) && /^[a-f0-9]{64}$/.test(r.key))
      add({ key: r.key, source: r.source, topic: r.topic })
  }
  for (const r of lines(log)) {
    if (r.kind !== 'run' || typeof r.id !== 'string' || !r.id) continue
    // A closure, a changed mind or a refused stop alone isn't evidence of a mistake.
    const reason = typeof r.reason === 'string' ? r.reason.trim() : ''
    if (r.decisionRevision > 0 && correction.test(reason)) add(mark('log', r.id, classify(reason)))
    else if (r.lessons > 0) add(mark('log', r.id, 'lesson'))
  }
  for (const c of comments) {
    if (c?.user?.login !== 'sockulags' || !Number.isSafeInteger(c.id) || typeof c.body !== 'string') continue
    const text = c.body.trim()
    if (correction.test(text) || /^\/darwin\s+/i.test(text)) add(mark('github', c.id, classify(text)))
  }
  const counts = Object.fromEntries(topics.map((t) => [t, 0]))
  const sources = { manual: 0, log: 0, hook: 0, github: 0 }
  for (const r of unique.values()) {
    counts[r.topic]++
    sources[r.source]++
  }
  return { counts, sources, total: unique.size }
}

export function researchIdeas(
  dir,
  comments = [],
  log = process.env.AGENT_OS_BETA_LOG || join(homedir(), '.agent-os', 'runs.jsonl'),
) {
  const runs = lines(log).filter(
    (r) =>
      r.kind === 'run' &&
      typeof r.id === 'string' &&
      r.id &&
      r.decisionRevision > 0 &&
      typeof r.reason === 'string' &&
      correction.test(r.reason.trim()),
  )
  const reviews = comments
    .filter(
      (c) =>
        c?.user?.login === 'sockulags' &&
        Number.isSafeInteger(c.id) &&
        typeof c.body === 'string' &&
        !/^\/darwin\s+/i.test(c.body.trim()) &&
        correction.test(c.body.trim()),
    )
    .map((c) => ({ id: 'github-' + c.id, reason: c.body, source: 'github' }))
  return ideas(dir, comments, [...runs.map(({ id, reason }) => ({ id, reason })), ...reviews])
}
