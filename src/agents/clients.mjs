import { spawn } from 'node:child_process'
import { existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join, delimiter } from 'node:path'
import { homedir, tmpdir } from 'node:os'

export const clients = ['codex', 'claude', 'gemini']
export function selection(raw = clients.join(',')) {
  const ids = raw.split(',')
  if (!ids.every((id) => clients.includes(id)) || new Set(ids).size !== ids.length)
    throw Error('Choose unique clients from codex,claude,gemini')
  return ids
}
// Inherit session locations and network settings, never forward API or GitHub credentials.
export function clientEnv(source = process.env) {
  const names = [
    'PATH',
    'HOME',
    'USERPROFILE',
    'SystemRoot',
    'ComSpec',
    'PATHEXT',
    'LOCALAPPDATA',
    'APPDATA',
    'ProgramFiles',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'SHELL',
    'USER',
    'USERNAME',
    'XDG_CONFIG_HOME',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'HTTPS_PROXY',
    'HTTP_PROXY',
    'NO_PROXY',
    'NODE_EXTRA_CA_CERTS',
    'SSL_CERT_FILE',
    'CODEX_HOME',
    'CLAUDE_CONFIG_DIR',
    'GOOGLE_CLOUD_PROJECT',
    'GOOGLE_CLOUD_PROJECT_ID',
  ]
  return {
    ...Object.fromEntries(names.filter((k) => source[k]).map((k) => [k, source[k]])),
    NO_COLOR: '1',
    DISABLE_AUTOUPDATER: '1',
  }
}
function binary(id) {
  if (process.platform === 'win32') {
    // npm's .cmd shim requires a shell. Use the same JS entry point directly instead.
    const pkg = { codex: '@openai/codex', claude: '@anthropic-ai/claude-code', gemini: '@google/gemini-cli' }[
      id
    ]
    for (const dir of process.env.PATH.split(delimiter).filter(Boolean)) {
      const exe = join(dir, id + '.exe')
      if (existsSync(exe)) return [exe]
      const root = join(dir, 'node_modules', pkg)
      if (existsSync(join(root, 'package.json'))) {
        const { bin } = JSON.parse(readFileSync(join(root, 'package.json')))
        const entry = join(root, typeof bin === 'string' ? bin : bin[id])
        return entry.toLowerCase().endsWith('.exe') ? [entry] : [process.execPath, entry]
      }
    }
  }
  return [id]
}
function invoke(id, args, cwd, input = '', timeout = 30000) {
  const [cmd, ...prefix] = binary(id)
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, [...prefix, ...args], {
      cwd,
      env: clientEnv(),
      windowsHide: true,
      timeout,
      killSignal: 'SIGKILL',
    })
    let stdout = '',
      stderr = ''
    child.on('error', () => reject(Error('missing')))
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      stdout += chunk
      if (stdout.length > 2e6) child.kill('SIGKILL')
    })
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-4096)
    })
    child.on('close', (code, signal) => {
      if (signal) return reject(Error('limit'))
      if (code !== 0)
        return reject(
          Error(
            /401|unauthorized|authentication|log in|refresh token/i.test(stderr + stdout)
              ? 'login'
              : 'failed',
          ),
        )
      resolve((args[0] === 'login' ? stdout + stderr : stdout).trim())
    })
  })
}

export function acceptsSession(id, status) {
  if (id === 'codex') return /logged in using chatgpt/i.test(status)
  if (id === 'claude')
    return (
      status.loggedIn === true &&
      ['claude.ai', 'claudeAi', 'oauth'].includes(status.authMethod) &&
      (!status.apiProvider || status.apiProvider === 'firstParty')
    )
  return status.security?.auth?.selectedType === 'oauth-personal'
}

async function session(id, dir) {
  try {
    let value
    if (id === 'codex') value = await invoke(id, ['login', 'status'], dir)
    else if (id === 'claude') value = JSON.parse(await invoke(id, ['auth', 'status', '--json'], dir))
    else value = JSON.parse(readFileSync(join(homedir(), '.gemini', 'settings.json'), 'utf8'))
    return acceptsSession(id, value)
  } catch {
    return false
  }
}
export async function ask(id, prompt) {
  const dir = mkdtempSync(join(tmpdir(), 'darwin-client-'))
  try {
    if (!(await session(id, dir))) throw Error('login')
    const call = (args) => invoke(id, args, dir, prompt, 180000)
    if (id === 'codex') {
      const output = join(dir, 'answer.txt')
      await call([
        'exec',
        '--ephemeral',
        '--ignore-user-config',
        '--skip-git-repo-check',
        '--sandbox',
        'read-only',
        '--color',
        'never',
        '-o',
        output,
        '-',
      ])
      return readFileSync(output, 'utf8').trim()
    }
    const raw =
      id === 'claude'
        ? await call([
            '-p',
            '--tools',
            '',
            '--strict-mcp-config',
            '--no-session-persistence',
            '--output-format',
            'json',
          ])
        : await call([
            '-p',
            'Follow the request on stdin. Do not use any tools.',
            '--approval-mode',
            'plan',
            '-o',
            'json',
          ])
    const envelope = JSON.parse(raw)
    const result = id === 'claude' ? envelope.result : envelope.response
    if (envelope.is_error || envelope.error || typeof result !== 'string') throw Error('failed')
    return result.trim()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function doctor(ids, live = false) {
  return Promise.all(
    ids.map(async (id) => {
      const dir = mkdtempSync(join(tmpdir(), 'darwin-doctor-'))
      const report = { id, state: 'missing' }
      try {
        report.version = (await invoke(id, ['--version'], dir)).match(/\d+\.\d+\.\d+(?:[-.a-z\d]+)?/i)?.[0]
        if (!report.version) return report
        report.state = 'login'
        if (await session(id, dir)) {
          report.state = 'session'
          if (live) {
            try {
              const reply = await ask(
                id,
                'Do not use tools. Validate this CLI integration by replying with only DARWIN_READY.',
              )
              report.state = reply === 'DARWIN_READY' ? 'ready' : 'failed'
            } catch (e) {
              report.state = e.message === 'login' ? 'login' : 'failed'
            }
          }
        }
      } catch {
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
      return report
    }),
  )
}
