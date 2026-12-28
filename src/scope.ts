import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Binding, Workspace } from './protocol'

// A fixed pipeline projects local ownership metadata before output reaches Node.
// Never pass a project, path or any other input from the panel to the shell.
const metadata = `"/Applications/Orca.app/Contents/Resources/bin/orca" worktree ps --environment local --limit 500 --json |
/usr/bin/jq -ce 'select(.ok and (.result.truncated|not)) | [.result.worktrees[] | select(.hostId=="local" and (.isArchived|not)) |
{id:.worktreeId, bot, home:.botHome, active:.isActive, path:(if .botHome then null else .path end),
released:.botOwner.released, status, time:.lastActivityAt}]'`
export type Row = {
  id: string
  bot: string | null
  home?: boolean
  active?: boolean
  path?: string
  released?: boolean
  status?: string
  time?: number
}
export async function localRows(): Promise<Row[]> {
  const { stdout } = await promisify(execFile)('/bin/bash', ['-o', 'pipefail', '-c', metadata], {
    timeout: 4500,
    maxBuffer: 512 * 1024,
    env: {
      HOME: process.env.HOME,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      TMPDIR: process.env.TMPDIR,
    },
  })
  return JSON.parse(stdout)
}
export type LocalTree = Workspace & { root: string }
export function scope(rows: Row[], bots: Binding[], trees: LocalTree[], contextId?: string) {
  const focused = rows.filter((r) => r.active)
  const path = trees.find((t) => t.id === contextId)?.root
  const context = rows.find(
    (r) => r.id === contextId || r.id === 'folder:' + contextId || (path && path === r.path),
  )
  if (focused.length > 1 || (context && focused.length && context !== focused[0])) return null
  const current = focused[0] ?? context
  if (!current?.bot || current.released) return null
  const homes = rows.filter((r) => r.home && r.bot === current.bot)
  if (homes.length !== 1) return null
  const bot = bots.find((b) => b.folder === homes[0].id && b.name === current.bot)
  if (!bot) return null
  const owned = trees.flatMap((tree) => {
    if (tree.project !== bot.project && tree.project !== bot.secondary) return []
    const matches = rows.filter((r) => !r.home && r.path === tree.root)
    if (matches.length !== 1) return []
    const row = matches[0]
    if (row.released || (row.bot !== bot.name && (row.bot || (!tree.primary && !isMain(tree)))))
      return []
    return [{ tree, row }]
  })
  if (!current.home && !owned.some((o) => o.row === current)) return null
  const preferred =
    owned.find((o) => o.row === current) ??
    owned
      .filter(
        (o) =>
          o.row.bot === bot.name &&
          ['working', 'permission', 'blocked', 'waiting'].includes(o.row.status ?? ''),
      )
      .sort((a, b) => (b.row.time ?? 0) - (a.row.time ?? 0))[0]
  return { bot, trees: owned.map((o) => o.tree), preferred: preferred?.tree.id ?? '' }
}
export function isMain(t: Workspace) {
  return t.branch === 'main' || t.branch === 'refs/heads/main'
}
