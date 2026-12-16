import { resolve, dirname, join } from 'node:path'
import fs from 'node:fs'
import { randomBytes, randomInt, createHash } from 'node:crypto'

const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const sha = (s) => createHash('sha256').update(s).digest('hex')
const id = () => randomBytes(8).toString('hex')
const save = (file, data) =>
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
const valid = (text) => typeof text === 'string' && text.trim().length > 0
const check = (condition, message) => {
  if (!condition) throw Error(message)
}
function shuffle(values) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[values[i], values[j]] = [values[j], values[i]]
  }
  return values
}

// Hand out one work folder per agent. Only the coordinator gets the private keys.
export function prepare(file, out) {
  const plan = read(file)
  const { title, question, criteria, perArm = 2 } = plan
  check(
    valid(title) &&
      valid(question) &&
      Array.isArray(criteria) &&
      criteria.length === 5 &&
      criteria.every(valid),
    'Provide a title, question and five criteria',
  )
  check(Number.isInteger(perArm) && perArm >= 2 && perArm <= 12, 'Use 2–12 workers per arm')
  const texts = [plan.baseline, plan.candidate].map((p) => fs.readFileSync(resolve(dirname(file), p), 'utf8'))
  check(texts.every(valid) && texts[0] !== texts[1], 'Need two distinct instructions')
  check(!fs.existsSync(out), 'Choose a new directory')
  const arms = shuffle(Array(perArm).fill('A').concat(Array(perArm).fill('B')))
  const keys = []
  for (const arm of arms) {
    const folder = id()
    const dir = join(out, 'work', folder)
    fs.mkdirSync(dir, { recursive: true })
    const instructions = texts[arm === 'A' ? 0 : 1]
    fs.writeFileSync(join(dir, 'instructions.md'), instructions)
    fs.writeFileSync(join(dir, 'task.md'), question)
    keys.push({ arm, folder, hash: sha(instructions) })
  }
  save(join(out, 'private.json'), { title, question, criteria, keys })
}

export function collect(folder) {
  const { title, question, criteria, keys } = read(join(folder, 'private.json'))
  const answers = shuffle(keys).map(({ arm, folder: name, hash }) => {
    const dir = join(folder, 'work', name)
    check(
      sha(fs.readFileSync(join(dir, 'instructions.md'))) === hash &&
        fs.readFileSync(join(dir, 'task.md'), 'utf8') === question,
      'Inputs changed in ' + name,
    )
    const text = fs.readFileSync(join(dir, 'answer.md'), 'utf8')
    check(valid(text) && text.length <= 100000, 'Missing or oversized response in ' + name)
    return { arm, text, id: id(), hash: sha(text) }
  })
  const packet = { title, question, criteria, answers: answers.map(({ id, text }) => ({ id, text })) }
  const dest = join(folder, 'review.json')
  save(dest, packet)
  save(join(folder, 'mapping.json'), {
    digest: sha(fs.readFileSync(dest)),
    labels: answers.map(({ id, arm, hash }) => ({ id, arm, hash })),
  })
}

export function unblind(folder, scoreFile) {
  const { digest, labels } = read(join(folder, 'mapping.json'))
  const file = join(folder, 'review.json')
  check(sha(fs.readFileSync(file)) === digest, 'Review packet has changed')
  const { title, question, criteria, answers } = read(file)
  const scores = read(scoreFile)
  check(Object.keys(scores).length === labels.length, 'Expected one score per note')
  const notes = labels.map(({ id, arm, hash }) => {
    const marks = scores[id]
    check(
      Array.isArray(marks) && marks.length === 5 && marks.every((n) => n === 0 || n === 1),
      'Expected five 0/1 marks for ' + id,
    )
    const summary = answers.find((a) => a.id === id).text
    check(sha(summary) === hash, 'Answer changed')
    return { arm, sha256: hash, summary, marks }
  })
  const report = { schema: 'darwin-blind/v1', title, question, criteria, notes }
  save(join(folder, 'blind.json'), report)
  return report
}
