import { resolve, join } from 'node:path'
import { existsSync, readFileSync, statSync, lstatSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { write } from './learn.mjs'
import { selection } from '../agents/clients.mjs'

const hosts = {
  codex: ['.codex', 'hooks.json', 'UserPromptSubmit'],
  claude: ['.claude', 'settings.local.json', 'UserPromptSubmit'],
  gemini: ['.gemini', 'settings.json', 'BeforeAgent'],
}
// No user text in the command. Keep unrelated groups and settings intact.
export function configure(config, id, command, remove) {
  const event = hosts[id][2]
  config.hooks ??= {}
  const groups = config.hooks[event] ?? []
  const next = groups
    .map((group) => {
      if (!Array.isArray(group.hooks)) throw Error('Unrecognised hook format')
      const hooks = group.hooks.filter((h) => h.command !== command)
      return hooks.length ? { ...group, hooks } : null
    })
    .filter(Boolean)
  if (!remove) next.push({ hooks: [{ type: 'command', command, timeout: id === 'gemini' ? 3000 : 3 }] })
  if (next.length) config.hooks[event] = next
  else delete config.hooks[event]
  return config
}
export function configureProject(folder, args, cli) {
  if (!folder || !statSync(folder).isDirectory()) throw Error('Choose a project folder')
  const { values } = parseArgs({
    args,
    options: { providers: { type: 'string' }, remove: { type: 'boolean' } },
  })
  const paths = [process.execPath, cli]
  if (paths.some((p) => /["$`%\r\n!]/.test(p)))
    throw Error('Use an installation path without shell expansion characters')
  const cmd = (process.platform === 'win32' ? 'node' : '"' + paths[0] + '"') + ' "' + cli + '" capture'
  const changes = []
  for (const id of selection(values.providers)) {
    const [name, file] = hosts[id],
      dir = resolve(folder, name),
      path = join(dir, file)
    if (values.remove && !existsSync(path)) continue
    for (const entry of [dir, path])
      if (existsSync(entry) && lstatSync(entry).isSymbolicLink())
        throw Error('Refusing to overwrite a linked config')
    const config = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
    if (!config || typeof config !== 'object' || Array.isArray(config) || Array.isArray(config.hooks))
      throw Error('Invalid settings')
    changes.push({ dir, file, config: configure(config, id, cmd, values.remove) })
  }
  for (const { dir, file, config } of changes) {
    write(dir, file, config)
    console.log(values.remove ? 'Removed listener from' : 'Listener installed in', join(dir, file))
  }
}
