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
import { scope, isMain, localRows, type LocalTree, type Row } from './scope'
import type { Entry, Target, Listing, View, Resume, Binding, Project } from './protocol'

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
type Scope = NonNullable<ReturnType<typeof scope>>
function checked(data: Scope | null, target: Target, dir = false) {
  const tree = data?.trees.find(
    (t) => t.id === target.id && t.project === target.project && t.branch === target.branch,
  )
  if (!tree || data?.bot.folder !== target.folder || realpathSync.native(tree.root) !== tree.root)
    deny()
  if (
    target.snapshot !== undefined &&
    (!tree.primary ||
      !tree.git ||
      typeof target.snapshot !== 'string' ||
      target.snapshot !== localMain(tree.root))
  )
    deny()
  partsFor(target.path, dir)
  return tree.root
}
function partsFor(path: string, dir: boolean) {
  const parts = dir && path === '' ? [] : path.split('/')
  if (!parts.every(allowed)) deny()
  return parts
}
function resolve(root: string, target: Target, dir = false) {
  if (target.snapshot !== undefined) deny()
  const parts = partsFor(target.path, dir)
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

// No file contents. Revalidate each directory by identity and change times on every hit.
export function directoryCache() {
  const cache = new Map<string, { stamp: string; value: Listing }>()
  return (root: string, target: Target, force = false) => {
    const { snapshot, path } = target
    const key = JSON.stringify([root, target.folder, target.id, target.branch, snapshot, path])
    const live = snapshot ? null : resolve(root, target, true)
    const stamp = live
      ? [live.stat.dev, live.stat.ino, live.stat.mtimeMs, live.stat.ctimeMs].join(':')
      : snapshot!
    const old = cache.get(key)
    cache.delete(key)
    if (!force && old?.stamp === stamp) {
      cache.set(key, old)
      return old.value
    }
    const rows = live
      ? readdirSync(live.file, { withFileTypes: true })
          .filter((e) => e.isDirectory() || e.isFile())
          .map((e) => ({ name: e.name, dir: e.isDirectory() }))
      : snapshotEntries(root, snapshot!, path).map(({ name, dir }) => ({ name, dir }))
    if (live) {
      const after = lstatSync(live.file)
      if (
        realpathSync.native(live.file) !== live.file ||
        after.ino !== live.stat.ino ||
        after.dev !== live.stat.dev
      )
        deny()
    }
    const value = listing(rows.filter((e) => allowed(e.name)))
    if (cache.size >= 48) cache.delete(cache.keys().next().value!)
    cache.set(key, { stamp, value })
    return value
  }
}

function options(data: Scope, projects: Project[]) {
  const { bot, trees } = data
  const result: { key: string; label: string; tree: LocalTree; snapshot?: string }[] = []
  for (const project of [bot.project, bot.secondary]) {
    if (!project) continue
    const group = trees.filter((t) => t.project === project)
    const projectName = projects.find((p) => p.id === project)?.name ?? ''
    const prefix = bot.secondary ? projectName + ' / ' : ''
    const primary = group.find((t) => t.primary && t.git)
    if (primary && !group.some(isMain) && realpathSync.native(primary.root) === primary.root) {
      const commit = localMain(primary.root)
      if (commit)
        result.push({
          key: 'main:' + project,
          label: (prefix || projectName + ' · ') + 'main · read only · ' + commit.slice(0, 8),
          tree: primary,
          snapshot: commit,
        })
    }
    for (const tree of group) {
      const branch = tree.branch?.replace(/^refs\/heads\//, '') || 'Detached HEAD'
      result.push({
        key: tree.id,
        label: [...new Set([projectName, tree.name, branch].filter(Boolean))].join(' · '),
        tree,
      })
    }
  }
  return result
}
function view(
  data: Scope,
  projects: Project[],
  input: Resume,
  list: ReturnType<typeof directoryCache>,
): View | null {
  const choices = options(data, projects)
  const sameBot = input.previous?.folder === data.bot.folder
  const current =
    (sameBot && choices.find((o) => o.key === input.choice)) ||
    choices.find((o) => o.key === data.preferred) ||
    choices.find((o) => o.tree.project === data.bot.project && (o.snapshot || isMain(o.tree))) ||
    choices.find((o) => o.tree.project === data.bot.project && o.tree.primary)
  if (!current) return null
  const { tree, snapshot, key } = current
  const target: Target = {
    folder: data.bot.folder,
    project: tree.project,
    id: tree.id,
    branch: tree.branch,
    path: '',
    ...(snapshot ? { snapshot } : {}),
  }
  const root = checked(data, target, true)
  const previous = input.previous
  const resume =
    sameBot &&
    previous?.id === target.id &&
    previous.branch === target.branch &&
    previous.snapshot === snapshot
  const dirs: View['dirs'] = []
  let more = false,
    size = 0
  const paths = resume
    ? [...new Set(input.paths.filter(Boolean))].slice(0, 24).sort((a, b) => a.length - b.length)
    : []
  for (const path of ['', ...paths]) {
    if (path) {
      const slash = path.lastIndexOf('/')
      const parent = dirs.find(([dir]) => dir === path.slice(0, Math.max(0, slash)))
      if (!parent?.[1].some((e) => e.dir && e.name === path.slice(slash + 1))) continue
    }
    const listing = list(root, { ...target, path }, input.force)
    size += Buffer.byteLength(JSON.stringify(listing.entries))
    if (size > 190000) {
      more = true
      break
    }
    dirs.push([path, listing.entries])
    more ||= listing.more
  }
  return {
    bot: data.bot.name,
    options: choices.map(({ key, label }) => ({ key, label })),
    key,
    target,
    dirs,
    more,
  }
}

export function register(
  orca: OrcaWorkerApi,
  rows: () => Promise<Row[]>,
  defaults: (projects: Project[]) => Binding[],
) {
  const list = directoryCache()
  async function inspect() {
    const [all, metadata, ctx] = await Promise.all([
      inventory(orca),
      rows(),
      orca.host.call('workspace.readContext'),
    ])
    const data = scope(metadata, defaults(all.projects), all.trees, ctx?.workspaceId)
    return { data, projects: all.projects }
  }
  orca.panels.handle('files.view', async (input) => {
    const { data, projects } = await inspect()
    return data ? view(data, projects, input, list) : null
  })
  orca.panels.handle('files.list', async (target) => {
    const root = checked((await inspect()).data, target, true)
    return list(root, target)
  })
  orca.panels.handle('files.preview', async (target) => {
    if (!previewable(target.path)) return { text: null }
    const root = checked((await inspect()).data, target)
    return {
      text: target.snapshot
        ? safeText(snapshotBlob(root, target.snapshot, target.path, limit))
        : preview(resolve(root, target)),
    }
  })
  orca.panels.handle('files.open', async (target) => {
    const root = checked((await inspect()).data, target)
    resolve(root, target)
    return orca.host.call('editor.open', { workspaceId: target.id, path: target.path })
  })
}
export default function activate(orca: OrcaWorkerApi) {
  register(orca, localRows, bindings)
}
