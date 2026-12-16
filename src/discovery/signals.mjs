import { createHmac, randomBytes } from 'node:crypto'
import { appendFileSync, readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { digest } from '../agents/history.mjs'

const tokens = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .match(/[\p{L}][\p{L}-]{3,48}/gu) ?? []
const stop = new Set(
  'detta inte vill ska från bara också finns istället jag missade nästa redan skulle varför glömde need your when from with have that this should could before please just forgot missed instead meant asked because after about what which where must'.split(
    ' ',
  ),
)
const terms = (text) => [...new Set(tokens(text).filter((w) => !stop.has(w)))]

function secret(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = join(dir, 'match.key')
  try {
    writeFileSync(file, randomBytes(32), { mode: 0o600, flag: 'wx' })
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  return readFileSync(file)
}
const tag = (key, word) => createHmac('sha256', key).update(word).digest('hex').slice(0, 32)
export function brief(text) {
  if (
    typeof text !== 'string' ||
    text.trim().length < 10 ||
    text.length > 900 ||
    /[\u0000-\u001f]|https?:\/\/|[\w.-]+@[\w.-]+|(?:password|secret|token|key|lösenord)\s*[:=]|(?:gh[pousr]_|sk-|github_pat_)[a-zA-Z0-9_-]{10,}|[A-Za-z0-9+/_-]{48,}/i.test(
      text,
    )
  )
    throw Error('Use 10–900 characters of shareable feedback on one line. Omit links and private values.')
  return text.trim()
}
export function enqueue(dir, text, source = 'idea', session = '') {
  const key = secret(dir)
  const data =
    source === 'hook'
      ? {
          terms: terms(text)
            .slice(0, 45)
            .map((w) => tag(key, w)),
        }
      : { brief: brief(text) }
  if (data.terms && !data.terms.length) return
  const id = digest(JSON.stringify(data))
  appendFileSync(
    join(dir, 'ideas.jsonl'),
    JSON.stringify({ ...data, source, id, session: tag(key, session) }) + '\n',
    { mode: 0o600 },
  )
  return id
}

export function ideas(dir, comments = [], log = []) {
  const file = join(dir, 'ideas.jsonl')
  const rows = []
  if (existsSync(file) && statSync(file).size > 64 * 1024 * 1024) throw Error('Idea log exceeds 64 MiB')
  if (existsSync(file))
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      try {
        const r = JSON.parse(line)
        if (!['idea', 'hook'].includes(r.source)) continue
        if (r.source === 'idea') rows.push({ source: r.source, brief: brief(r.brief), session: r.session })
        else if (
          Array.isArray(r.terms) &&
          r.terms.length <= 45 &&
          r.terms.every((t) => /^[a-f0-9]{32}$/.test(t))
        )
          rows.push({ source: 'hook', terms: r.terms, session: r.session })
      } catch {}
    }
  for (const c of comments) {
    if (c?.user?.login !== 'sockulags' || !Number.isSafeInteger(c.id) || typeof c.body !== 'string') continue
    if (!/^\/darwin\s+/i.test(c.body.trim())) continue
    try {
      rows.push({
        brief: brief(
          c.body
            .trim()
            .replace(/^\/darwin\s+/i, '')
            .replace(/\s+/g, ' '),
        ),
        source: 'github',
        session: String(c.id),
      })
    } catch {}
  }
  if (log.length) {
    const key = secret(dir)
    for (const { reason, id, source = 'log' } of log) {
      const features = terms(reason)
        .slice(0, 45)
        .map((w) => tag(key, w))
      if (features.length) rows.push({ source, terms: features, session: tag(key, id) })
    }
  }
  const groups = new Map()
  for (const r of rows) {
    const id = digest(JSON.stringify(r.brief ? { brief: r.brief } : { terms: r.terms }))
    if (!groups.has(id)) groups.set(id, { ...r, id, seen: new Set() })
    groups.get(id).seen.add(r.session)
  }
  return [...groups.values()]
    .map(({ seen, session, ...r }) => ({ ...r, count: seen.size }))
    .sort((a, b) => Number(!!b.brief) - Number(!!a.brief) || b.count - a.count)
}

// Matching runs locally. Only public repo excerpts and explicitly shareable briefs reach agents.
export function retrieve(dir, signal, files) {
  const key = signal.brief ? null : secret(dir)
  const reference = new Set(signal.brief ? terms(signal.brief) : signal.terms)
  const cache = new Map()
  const relevant = (word) => {
    if (!key) return reference.has(word)
    if (!cache.has(word)) cache.set(word, reference.has(tag(key, word)))
    return cache.get(word)
  }
  const freq = new Map()
  const index = []
  for (const [path, content] of files) {
    const words = terms(path + ' ' + content).filter(relevant)
    for (const w of words) freq.set(w, (freq.get(w) ?? 0) + 1)
    if (words.length) index.push({ path, content, words })
  }
  const ranked = index
    .map(({ path, content, words }) => {
      const value = (w) => Math.log((1 + files.size) / freq.get(w))
      const score = words.reduce((n, w) => n + value(w) * (path.toLowerCase().includes(w) ? 3 : 1), 0)
      const best = words.sort((a, b) => value(b) - value(a))[0]
      const start = Math.max(0, content.toLowerCase().indexOf(best) - 230)
      return { path, score, excerpt: content.slice(start, start + 720) }
    })
    .sort((a, b) => b.score - a.score)
  if (!signal.brief && (!ranked.length || ranked[0].score < Math.min(2, Math.log(1 + files.size)))) return []
  return ranked.slice(0, 10).map(({ path, excerpt }) => ({ path, excerpt }))
}
