import { digest } from '../agents/history.mjs'

// A rejected trial is evidence for a new hypothesis, never approval to relax its checks.
export function queueIdeas(open, base, memory, publish) {
  const ranked = []
  for (const signal of open) {
    const key = digest(base + signal.id)
    const previous = memory[key]
    if (memory['published-' + signal.id] || previous === 'rejected' || (!publish && previous === 'measured'))
      continue
    const lessons = previous?.lessons ?? []
    if (lessons.length >= 2) continue
    ranked.push({ signal, key, lessons })
  }
  return ranked.sort((a, b) => a.lessons.length - b.lessons.length)
}
export function learnFailure(memory, entry, report, reason) {
  const title = report.discovery?.title
  if (!title || reason === 'weak-signal' || reason === 'scout') {
    memory[entry.key] = 'rejected'
    return
  }
  memory[entry.key] = { lessons: [...entry.lessons, { title, reason }] }
}
