import { randomUUID } from 'node:crypto'
import { Abstain } from './protocol.mjs'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, lstatSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { git, root } from '../agents/history.mjs'

export function snapshot(work, dir, changes = {}) {
  for (const name of git(work, 'ls-files', '-z').split('\0').filter(Boolean)) {
    const file = join(work, name),
      to = join(dir, name)
    if (!lstatSync(file).isFile()) throw Error('Unsupported tracked file')
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(file, to)
    if (Object.hasOwn(changes, name)) writeFileSync(to, changes[name])
  }
}

export function isolate(dir, args, input = '') {
  const container = 'darwin-' + randomUUID()
  const node = ['--max-old-space-size=256', ...args]
  const linux =
    process.env.DARWIN_ISOLATION !== 'docker' && process.platform === 'linux' && existsSync('/usr/bin/bwrap')
  // Only runtime libraries and a tracked, read-only snapshot enter the mount namespace.
  if (!linux && dir.includes(',')) throw Error('Use a temporary folder without commas')
  const command = linux
    ? [
        '/usr/bin/prlimit',
        '--cpu=60',
        '--nofile=256',
        '--nproc=4096',
        '--fsize=33554432',
        '/usr/bin/bwrap',
        '--unshare-all',
        '--unshare-user',
        '--disable-userns',
        '--new-session',
        '--die-with-parent',
        '--clearenv',
        '--cap-drop',
        'ALL',
        '--ro-bind',
        '/usr/lib',
        '/usr/lib',
        '--symlink',
        'usr/lib',
        '/lib',
        ...(existsSync('/usr/lib64')
          ? ['--symlink', 'usr/lib64', '/lib64', '--ro-bind', '/usr/lib64', '/usr/lib64']
          : []),
        '--ro-bind',
        process.execPath,
        '/bin/node',
        '--ro-bind',
        '/usr/bin/git',
        '/bin/git',
        '--ro-bind',
        '/usr/share/git-core',
        '/usr/share/git-core',
        '--ro-bind',
        '/bin/sh',
        '/bin/sh',
        '--setenv',
        'PATH',
        '/bin',
        '--dev',
        '/dev',
        '--proc',
        '/proc',
        '--size',
        '134217728',
        '--tmpfs',
        '/tmp',
        '--setenv',
        'HOME',
        '/tmp',
        '--setenv',
        'LANG',
        'C.UTF-8',
        '--ro-bind',
        dir,
        '/repo',
        '--chdir',
        '/repo',
        '/bin/node',
        ...node,
      ]
    : [
        'docker',
        'run',
        '--name',
        container,
        '--rm',
        '--pull=never',
        '--network=none',
        '--read-only',
        '--cap-drop=ALL',
        '--user',
        String(process.getuid?.() ?? 1000) + ':' + String(process.getgid?.() ?? 1000),
        '--security-opt=no-new-privileges',
        '--pids-limit=128',
        '--memory=768m',
        '--cpus=2',
        '--mount',
        'type=bind,source=' + dir + ',target=/repo,readonly',
        '--workdir=/repo',
        '--tmpfs',
        '/tmp:rw,size=134217728',
        '-e',
        'HOME=/tmp',
        '-i',
        'node:24-bookworm',
        'timeout',
        '-s',
        'KILL',
        input ? '10' : '110',
        'node',
        ...node,
      ]
  const result = spawnSync(command[0], command.slice(1), {
    env: linux ? { PATH: '/usr/bin:/bin' } : process.env,
    input,
    encoding: 'utf8',
    timeout: (input ? 12000 : 120000) + (linux ? 0 : 60000),
    killSignal: 'SIGKILL',
    maxBuffer: 2000000,
  })
  if (!linux && result.error)
    spawnSync('docker', ['rm', '--force', container], { timeout: 30000, stdio: 'ignore' })
  if (input && result.status === 1 && !result.error && /Node\.js v\d+/i.test(result.stderr))
    throw new Abstain('probe-error')
  if (result.status !== 0 || result.error)
    throw Error(
      'Isolated ' +
        (input ? 'probe' : args[0]) +
        ' failed. Check ' +
        (linux ? 'Bubblewrap and user namespaces' : 'Docker with node:24-bookworm') +
        ' and the test contract.',
    )
  return result.stdout
}
export function suite(dir, list, run = isolate) {
  const tap = run(dir, ['--test', '--test-reporter=tap', '--test-concurrency=2', ...list])
  const passed = Number(tap.match(/^# pass (\d+)$/m)?.[1])
  const skipped = tap
    .split('\n')
    .filter((l) => l.includes('# SKIP'))
    .map((l) => l.replace(/^ok \d+ - /, ''))
    .sort()
  if (
    !passed ||
    !/^# fail 0$/m.test(tap) ||
    !/^# cancelled 0$/m.test(tap) ||
    !/^# todo 0$/m.test(tap) ||
    Number(tap.match(/^# skipped (\d+)$/m)?.[1]) !== skipped.length ||
    Number(tap.match(/^# tests (\d+)$/m)?.[1]) !== passed + skipped.length
  )
    throw Error('Incomplete suite')
  for (const path of [
    root + '/scripts/lint-contract.mjs',
    'scripts/validate-agent-os.mjs',
    'scripts/test-validate-agent-os.mjs',
    'scripts/test-eval-agent-behavior.mjs',
    'plugins/agent-os-dev/skills/batch-work/scripts/test-manifest-hash.mjs',
  ])
    run(dir, [path])
  return { passed, skipped }
}
