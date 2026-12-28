import type { OrcaWorkerApi } from 'orca/worker'
import {
  constants,
  lstatSync,
  openSync,
  fstatSync,
  readSync,
  closeSync,
  readdirSync,
  realpathSync,
} from 'node:fs'
import { join, normalize } from 'node:path'
import { homedir } from 'node:os'
import { bindings } from './defaults'
import { localMain, snapshotEntries, snapshotBlob } from './snapshot'
import type { Catalog, Entry, Target } from './protocol'

// A panel can supply IDs and relative names only. Re-resolve both IDs for every operation.
function localRoot(path: string) {
  return (
    path.startsWith('/') &&
    path !== '/' &&
    !path.includes('\\') &&
    normalize(path) === path &&
    !path.endsWith('/') &&
    path !== homedir() &&
    path.slice(1).split('/').every(allowed)
  )
}
function uniqueIds<T extends { id: string }>(rows: T[]) {
  const seen = new Set<string>(),
    duplicates = new Set<string>()
  for (const { id } of rows) {
    if (seen.has(id)) duplicates.add(id)
    seen.add(id)
  }
  return rows.filter((row) => !duplicates.has(row.id))
}
async function inventory(orca: OrcaWorkerApi) {
  const [p, w] = await Promise.all([
    orca.host.call('project.list'),
    orca.host.call('workspace.list'),
  ])
  const projects = uniqueIds(p.projects.filter((x) => x.hostId === 'local' && localRoot(x.path)))
  const byId = new Map(projects.map((p) => [p.id, p]))
  const trees = uniqueIds(w.workspaces).flatMap((row) => {
    const project = byId.get(row.projectId ?? '')
    if (
      !project ||
      row.hostId !== 'local' ||
      !localRoot(row.path) ||
      (row.kind === 'folder' && row.path !== project.path)
    )
      return []
    return [
      {
        id: row.id,
        project: project.id,
        name: row.name,
        branch: row.branch,
        git: project.kind === 'git' && row.kind === 'worktree',
        primary: row.path === project.path,
        root: row.path,
      },
    ]
  })
  return { projects, trees, truncated: p.truncated || w.truncated }
}
const protectedName =
  /^(?:\.git|\.orca|\.ssh|\.gnupg|\.aws|\.config|\.kube|\.docker|\.netrc|\.npmrc|\.pypirc|\.env.*|id_(?:rsa|ed25519|ecdsa|dsa).*|.*(?:credential|password|secret|private[-_]?key|token).*|.*\.(?:pem|p12|pfx|key|keystore|jks|kdbx))$/i
function allowed(name: string) {
  return (
    !!name &&
    name !== '.' &&
    name !== '..' &&
    !/[\\/:\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name) &&
    !protectedName.test(name)
  )
}
function deny(): never {
  throw new Error('File or workspace unavailable. Refresh and try again.')
}
async function rootFor(orca: OrcaWorkerApi, target: Target, dir = false) {
  const parts = target.path === '' && dir ? [] : target.path.split('/')
  if (!parts.every(allowed)) deny()
  const { trees } = await inventory(orca)
  const matches = trees.filter((t) => t.id === target.id && t.project === target.project)
  if (matches.length !== 1) deny()
  const { root, primary, git } = matches[0]
  if (realpathSync.native(root) !== root) deny()
  if (
    target.snapshot !== undefined &&
    (!primary || !git || typeof target.snapshot !== 'string' || target.snapshot !== localMain(root))
  )
    deny()
  return { root, primary: primary && git, parts }
}
async function resolve(orca: OrcaWorkerApi, target: Target, dir = false) {
  if (target.snapshot !== undefined) deny()
  const { root, parts } = await rootFor(orca, target, dir)
  let file = root
  for (const part of parts) {
    file = join(file, part)
    if (lstatSync(file).isSymbolicLink()) deny()
  }
  const stat = lstatSync(file)
  if (
    realpathSync.native(file) !== file ||
    (dir ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
  )
    deny()
  return { file, stat }
}
const limit = 16384
function previewable(relative: string) {
  return (
    /\.(?:md|txt|css|tsx?|jsx?|py|rs|go|java|swift|cpp|h|html|json|ya?ml|toml|sql|vue|svelte|sh|mjs|cjs)$/i.test(
      relative,
    ) &&
    !/\/\.|config|auth|passwd|login|sensitive|personal|private|finance|bank|customer|patient|cookie|session|api[-_]?key|vault|identity|keychain|wallet|seed|kube|service[-_]?account|encrypted|settings|\.lock/i.test(
      '/' + relative,
    )
  )
}
function safeText(bytes: Buffer | null) {
  if (!bytes || bytes.length > limit) return null
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  return /[\x00-\x08\x0b\x0c\x0e-\x1f]|AKIA[0-9A-Z]{16}|DATABASE_URL|BEGIN [A-Z ]*KEY|password|passwd|secret|token|api[-_ ]?key|authorization|bearer|private key|credential|[\w+\/-]{32,}|(?:sk|ghp|xoxb)[_-][\w-]{8,}/i.test(
    text,
  )
    ? null
    : text
}
function preview({ file, stat }: Awaited<ReturnType<typeof resolve>>) {
  if (stat.size > limit) return null
  const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const current = fstatSync(fd)
    if (
      current.ino !== stat.ino ||
      current.dev !== stat.dev ||
      current.size !== stat.size ||
      current.nlink !== 1
    )
      deny()
    const bytes = Buffer.alloc(stat.size)
    if (readSync(fd, bytes) !== stat.size) deny()
    return safeText(bytes)
  } finally {
    closeSync(fd)
  }
}

function listing(entries: Entry[]) {
  entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
  return { entries: entries.slice(0, 300), more: entries.length > 300 }
}

export default function activate(orca: OrcaWorkerApi) {
  orca.panels.handle('files.main', async ({ id, project }) => {
    const { root, primary } = await rootFor(orca, { id, project, path: '' }, true)
    return { commit: primary ? localMain(root) : null }
  })
  orca.panels.handle('files.catalog', async (): Promise<Catalog> => {
    const { projects, trees, truncated } = await inventory(orca)
    return {
      defaults: bindings(projects),
      projects: projects.map(({ id, name }) => ({ id, name })),
      trees: trees.map(({ root, ...tree }) => tree),
      truncated,
    }
  })
  orca.panels.handle('files.list', async (target) => {
    if (target.snapshot !== undefined) {
      const { root } = await rootFor(orca, target, true)
      return listing(
        snapshotEntries(root, target.snapshot, target.path)
          .filter((e) => allowed(e.name))
          .map(({ name, dir }) => ({ name, dir })),
      )
    }
    const { file, stat } = await resolve(orca, target, true)
    const entries = readdirSync(file, { withFileTypes: true })
      .filter((e) => allowed(e.name) && (e.isDirectory() || e.isFile()))
      .map((e) => ({ name: e.name, dir: e.isDirectory() }))

    const after = lstatSync(file)
    if (realpathSync.native(file) !== file || after.ino !== stat.ino || after.dev !== stat.dev)
      deny()
    return listing(entries)
  })
  orca.panels.handle('files.preview', async (target) => {
    if (!previewable(target.path)) return { text: null }
    if (target.snapshot !== undefined) {
      const { root } = await rootFor(orca, target)
      return { text: safeText(snapshotBlob(root, target.snapshot, target.path, limit)) }
    }
    return { text: preview(await resolve(orca, target)) }
  })
  orca.panels.handle('files.open', async (target) => {
    await resolve(orca, target)
    return orca.host.call('editor.open', { workspaceId: target.id, path: target.path })
  })
}
