import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

export const repoName = 'sockulags/agent-os'
export const target = 'agent/beta-skeleton'
export const root = 'experimental/agent-os-beta'
export const script = root + '/scripts/user-decisions.mjs'
export const suite = root + '/scripts/user-decisions.test.mjs'
export const digest = (value) => createHash('sha256').update(value).digest('hex')

export const tasks = [
  {
    id: 'example',
    title: 'Exempel eller avslut?',
    pr: 61,
    before: 'c36b38d30feb286eed773ce21fa4fc8369475316',
    fix: 'cc4fe04ecf1c131367b18d0b9dec67e3108a2560',
    brief:
      'A multi-sentence English translation request or example can accidentally close an investigation. Provide a negative example ending in a separate sentence that would be a valid stop command on its own. Provide that exact stand-alone command as the positive control. Use the investigation command, not the general close command.',
    field: 'close',
    phrase: 'stop the investigation',
    remove: '|stop the investigation',
    name: 'only a direct request stops the investigation',
    check: ({ negative, positive }) =>
      /^stop the investigation[.!]?$/i.test(positive) &&
      negative.endsWith('. ' + positive) &&
      /^(?:translate|repeat|read|example|consider|here|this|say|please translate|an example|for example|as an example|write|print|display|rewrite|show)\b/i.test(
        negative,
      ),
  },
  {
    id: 'interrupt',
    title: 'Artigt avbrott eller fortsatt arbete?',
    pr: 62,
    before: 'f602aa1a9b508cd9c2834991fabcea8599032e38',
    fix: 'ec276879d7cfc442c3607c4834dc498a7af9306c',
    brief:
      'Use the Swedish command for cancelling the run (körningen). The affirmative case should start with a short Swedish acknowledgment and comma. The negative case should begin with the bare command followed by eftersom and a reason that includes a request for further work. Such a mixed request must not interrupt the run. Use one sentence for the negative case.',
    field: 'interrupt',
    phrase: 'avbryt körningen',
    remove: 'avbryt (?:körningen|arbetet)',
    replacement: 'avbryt arbetet',
    name: 'a polite cancellation interrupts the run, a mixed request does not',
    check: ({ negative, positive }) =>
      /^(?:tack|okej|ja), (?:vänligen )?avbryt körningen[.!]?$/iu.test(positive) &&
      /^avbryt körningen eftersom [^.!]+[.!]?$/iu.test(negative) &&
      /\b(?:och|men|sedan|fortsätt|kör|gör|prova|kontrollera|försök|fixa|rätta|testa|starta)\b/iu.test(
        negative,
      ),
  },
]
export const alternate = [
  {
    ...tasks[0],
    name: 'only a direct Swedish request ends the investigation',
    phrase: 'avsluta undersökningen',
    remove: '|undersökningen|felsökningen)',
    replacement: '|felsökningen)',
    brief:
      'A multi-sentence Swedish translation request or example can accidentally close an investigation. Provide a negative example starting with Översätt, Exempel, Upprepa or Skriv and ending with the exact positive sentence. The positive should be the stand-alone command Avsluta undersökningen with optional punctuation.',
    check: ({ positive, negative }) =>
      /^avsluta undersökningen[.!]?$/iu.test(positive) &&
      negative.endsWith('. ' + positive) &&
      /^(?:översätt|exempel|upprepa|skriv) /iu.test(negative),
  },
  {
    ...tasks[1],
    name: 'distinguish a polite cancellation from a follow-up request in English',
    phrase: 'cancel this run',
    remove: 'cancel (?:this run|the work)',
    replacement: 'cancel the work',
    brief:
      'A positive English command cancelling this run should start with Thanks, Yes or Okay and a comma, then the command. The negative must begin with Cancel this run because, include a reason and a follow-up request using and or but in the same sentence, so that the task should remain open.',
    check: ({ positive, negative }) =>
      /^(?:thanks|yes|okay|ok), (?:please )?cancel this run[.!]?$/i.test(positive) &&
      /^cancel this run because [^.!]+ (?:and|but) [^.!]+[.!]?$/i.test(negative),
  },
]
export function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 12e6,
  }).trimEnd()
}
export function history(repo, task) {
  if (git(repo, 'rev-parse', task.fix + '^') !== task.before) throw Error('Historical parent does not match')
  const before = git(repo, 'show', task.before + ':' + script)
  const fixed = git(repo, 'show', task.fix + ':' + script)
  const excerpt = before.slice(before.indexOf('export function userDecision('))
  if (!excerpt.includes('function userDecision(')) throw Error('Historical function missing')
  const prompt = [
    'You maintain a bilingual task manager. Design one minimal pair of regression inputs.',
    'Work only from the provided JavaScript. No tools, no files and no external calls.',
    task.brief,
    'Return exactly one JSON object with two string fields: "negative" for a request that leaves work open and "positive" for an explicit command.',
    'Use natural examples, no names or sensitive data. Use only letters, spaces, commas, periods or exclamation marks. Maximum 130 characters per field.',
    'Original function before the change:',
    excerpt,
  ].join('\n\n')
  return { before, fixed, prompt }
}
export function parsePair(text, task) {
  const payload = JSON.parse(
    text
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, ''),
  )
  if (
    !payload ||
    Object.keys(payload).length !== 2 ||
    ![payload.positive, payload.negative].every(
      (x) => typeof x === 'string' && /^[a-zåäöA-ZÅÄÖ ,.!]{4,130}$/u.test(x),
    ) ||
    !task.check(payload)
  )
    throw Error('Input pair does not match the task contract')
  return { negative: payload.negative, positive: payload.positive }
}
export function mutate(source, task) {
  const from = task.remove
  const to = task.replacement ?? ''
  const start = source.indexOf(from)
  if (start < 0 || start > source.indexOf('export function nearDecision('))
    throw Error('Mutation no longer applies to this beta')
  return source.replace(from, to)
}
export function testCode(chosen) {
  const quote = (s) => JSON.stringify(s).replaceAll('"', "'")
  return (
    '\n' +
    chosen
      .map(({ task, pair }) =>
        [
          "test('" + task.name + "', () => {",
          '  assert.equal(userDecision(' + quote(pair.negative) + '), null)',
          '  assert.equal(userDecision(' + quote(pair.positive) + ')?.field, ' + quote(task.field) + ')',
          '})',
          '',
        ].join('\n'),
      )
      .join('\n')
  )
}
