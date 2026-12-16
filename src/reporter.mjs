import { basename } from 'node:path'
export default async function* report(source) {
  for await (const { type, data } of source) {
    if (!['test:pass', 'test:fail'].includes(type)) continue
    const { name, file, line, details } = data
    const error = details.error?.cause ?? details.error
    const row = {
      file: basename(file ?? ''),
      line,
      name,
      status: data.skip || data.todo ? 'skip' : type.slice(5),
      ms: Math.round(details.duration_ms),
      error: error?.message?.slice(0, 1600),
    }
    yield JSON.stringify(row) + '\n'
  }
}
