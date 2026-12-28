import { execFileSync } from 'node:child_process'
import { lstatSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

// Read raw objects only. Never invoke a shell, checkout filters, textconv or a remote.
function git(root: string, ...args: string[]) {
  const dir = join(root, '.git')
  if (!lstatSync(dir).isDirectory() || realpathSync.native(dir) !== dir)
    throw Error('No local Git directory')
  return execFileSync(
    '/usr/bin/git',
    ['--no-lazy-fetch', '--no-replace-objects', '--literal-pathspecs', '--git-dir=' + dir, ...args],
    {
      cwd: root,
      env: {
        PATH: '/usr/bin:/bin',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_ALLOW_PROTOCOL: '',
        GIT_OPTIONAL_LOCKS: '0',
        GIT_TERMINAL_PROMPT: '0',
      },
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 2500,
      maxBuffer: 2 * 1024 * 1024,
    },
  )
}
export function localMain(root: string) {
  try {
    const hash = git(root, 'rev-parse', '--verify', 'refs/heads/main^{commit}').toString().trim()
    return /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(hash) ? hash : null
  } catch {
    return null
  }
}
function rows(root: string, ref: string, path?: string) {
  const raw = git(root, 'ls-tree', '-z', ref, ...(path ? ['--', path] : []))
  return new TextDecoder('utf-8', { fatal: true })
    .decode(raw)
    .split('\0')
    .flatMap((line) => {
      const match = /^(040000 tree|100(?:644|755) blob) ([a-f0-9]+)\t(.+)$/s.exec(line)
      return match ? [{ name: match[3], dir: match[1] === '040000 tree', oid: match[2] }] : []
    })
}
export function snapshotEntries(root: string, commit: string, path: string) {
  return rows(root, path ? commit + ':' + path : commit)
}
export function snapshotBlob(root: string, commit: string, path: string, limit: number) {
  const item = rows(root, commit, path).find((row) => row.name === path && !row.dir)
  if (!item || !(Number(git(root, 'cat-file', '-s', item.oid)) <= limit)) return null
  return git(root, 'cat-file', 'blob', item.oid)
}
