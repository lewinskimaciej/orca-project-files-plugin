export type Workspace = {
  id: string
  project: string
  name: string
  branch: string | null
  primary: boolean
}
export type Project = { id: string; name: string }
export type Catalog = { projects: Project[]; trees: Workspace[]; truncated: boolean }
export type Entry = { name: string; dir: boolean }
export type Target = { project: string; id: string; path: string }

declare module 'orca' {
  interface PluginRequests {
    'files.catalog': { output: Catalog }
    'files.list': { input: Target; output: { entries: Entry[]; more: boolean } }
    'files.preview': { input: Target; output: { text: string | null } }
    'files.open': { input: Target; output: { opened: true } }
  }
}
