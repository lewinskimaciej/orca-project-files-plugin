import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Binding, Project } from './protocol'

// This user-owned file contains identifiers only. It cannot grant access to a path.
export function bindings(
  projects: Project[],
  file = join(homedir(), '.config', 'orca-project-files', 'bots.json'),
): Binding[] {
  try {
    const stat = lstatSync(file)
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.uid !== process.getuid?.() ||
      stat.mode & 0o077 ||
      stat.size > 32768 ||
      realpathSync.native(file) !== file
    )
      return []
    const rows = JSON.parse(readFileSync(file, 'utf8'))
    const match = (ids: unknown) => {
      if (!Array.isArray(ids)) return
      const matches = projects.filter((p) => ids.includes(p.id))
      return matches.length === 1 ? matches[0].id : undefined
    }
    const result: Binding[] = []
    for (const { name, displayName, folder, ids, secondary } of rows) {
      if (
        ![name, displayName, folder].every(
          (v) => typeof v === 'string' && v.length && v.length <= 128,
        ) ||
        !folder.startsWith('folder:')
      )
        continue
      const project = match(ids),
        extra = match(secondary)
      if (project)
        result.push({ name, displayName, folder, project, ...(extra ? { secondary: extra } : {}) })
    }
    return result.filter((b) =>
      result.every((other) => other === b || (other.name !== b.name && other.folder !== b.folder)),
    )
  } catch {
    return []
  }
}
