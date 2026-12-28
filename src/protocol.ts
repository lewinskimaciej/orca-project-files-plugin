export type Workspace = {
  id: string
  project: string
  name: string
  branch: string | null
  primary: boolean
  git?: boolean
}
export type Project = { id: string; name: string }
export type Binding = {
  name: string
  displayName: string
  folder: string
  project: string
  secondary?: string
}
export type Entry = { name: string; dir: boolean }
export type Target = {
  folder: string
  project: string
  id: string
  branch: string | null
  path: string
  snapshot?: string
}
export type Listing = { entries: Entry[]; more: boolean }
export type Option = { key: string; label: string }
export type View = {
  bot: string
  options: Option[]
  key: string
  target: Target
  dirs: [string, Entry[]][]
  more: boolean
}
export type Resume = { previous?: Target; choice?: string; paths: string[]; force?: boolean }
declare module 'orca' {
  interface PluginRequests {
    'files.view': { input: Resume; output: View | null }
    'files.list': { input: Target; output: Listing }
    'files.preview': { input: Target; output: { text: string | null } }
    'files.open': { input: Target; output: { opened: true } }
  }
}
