import {
  atom,
  read,
  set,
  update,
  host,
  on,
  plugin,
  Stack,
  Row,
  Select,
  Input,
  Text,
  Tree,
  IconButton,
  Button,
  CodeView,
  Spinner,
  type TreeItem,
  type PanelContext,
  type PluginEvents,
} from 'orca'
import type { Catalog, Entry, Workspace } from './protocol'

type Context = PluginEvents['workspace.changed']['context']
type Profile = { name: string; project: string }
const profiles = atom<Profile[]>('bots', [], { persist: 'plugin' })
const bot = atom(''),
  draft = atom(''),
  project = atom(''),
  workspace = atom(''),
  query = atom('')
const catalog = atom<Catalog | null>(null),
  message = atom('')
const folders = atom(new Map<string, Entry[]>()),
  expanded = atom<string[]>([])
const main = atom(''),
  snapshot = atom(false)
const selected = atom(''),
  preview = atom<string | null>(null)
let context: Pick<NonNullable<Context>, 'displayName' | 'workspaceId'> | null = null
let generation = 0,
  focusVersion = 0,
  previewVersion = 0

function reset() {
  generation++
  set(main, '')
  set(snapshot, false)
  set(workspace, '')
  set(folders, new Map())
  set(expanded, [])
  set(query, '')
  set(selected, '')
  set(preview, null)
  set(message, '')
}
function treesFor(id: string) {
  return read(catalog)?.trees.filter((t) => t.project === id) ?? []
}
function preferred(trees: Workspace[]) {
  return (
    trees.find((t) => t.branch === 'main' || t.branch === 'refs/heads/main') ??
    trees.find((t) => t.primary) ??
    (trees.length === 1 ? trees[0] : undefined)
  )
}
function target(path: string) {
  return {
    path,
    project: read(project),
    id: read(workspace),
    ...(read(snapshot) ? { snapshot: read(main) } : {}),
  }
}
async function load(path: string) {
  const version = generation
  try {
    const { entries, more } = await plugin.request('files.list', target(path))
    if (version !== generation) return
    update(folders, (old) => new Map(old).set(path, entries))
    if (more) set(message, 'Showing the first 300 entries in this folder.')
  } catch {
    if (version !== generation) return
    update(folders, (old) => new Map(old).set(path, []))
    set(message, 'Couldn’t read this folder. Check access and refresh.')
  }
}
function currentTree() {
  return read(snapshot) ? '@main' : read(workspace)
}
async function choose(id: string, tree = '') {
  reset()
  set(project, id)
  const trees = treesFor(id),
    primary = trees.find((t) => t.primary && t.git)
  const version = generation
  if (primary && !trees.some((t) => t.branch === 'main' || t.branch === 'refs/heads/main')) {
    const result = await plugin
      .request('files.main', { project: id, id: primary.id })
      .catch(() => null)
    if (version !== generation) return
    set(main, result?.commit ?? '')
  }
  const explicit = trees.find((t) => t.id === tree)
  const useSnapshot = !!read(main) && !explicit
  const choice = useSnapshot ? primary : (explicit ?? preferred(trees))
  set(snapshot, useSnapshot)
  set(workspace, choice?.id ?? '')
  if (choice) return load('')
}
function follow() {
  const data = read(catalog)
  const defaults = data?.defaults ?? []
  const id = context?.workspaceId
  const folder = defaults.find((b) => b.folder === id || b.folder.slice(7) === id)
  const workspaceMatch = data?.trees.find((t) => t.id === id)
  const names = defaults.filter(
    (b) => b.displayName === context?.displayName || b.name === context?.displayName,
  )
  const named =
    names.length === 1
      ? names[0]
      : read(profiles).find(
          (p) =>
            p.name === context?.displayName && data?.projects.some((item) => item.id === p.project),
        )
  const profile = folder ?? (workspaceMatch ? undefined : named)
  set(bot, profile?.name ?? '')
  set(draft, '')
  return choose(profile?.project ?? workspaceMatch?.project ?? '')
}
async function refresh(keep = true) {
  const previous = currentTree()
  reset()
  const version = generation
  set(catalog, null)
  try {
    const data = await plugin.request('files.catalog')
    if (version !== generation) return
    set(catalog, data)
    if (keep && data.projects.some((p) => p.id === read(project)))
      return choose(read(project), previous)
    return follow()
  } catch {
    if (version === generation) set(message, 'Couldn’t load projects. Try refreshing.')
  }
}
function focus(next: Context) {
  focusVersion++
  if (
    context?.workspaceId === next?.workspaceId &&
    context?.displayName === next?.displayName &&
    read(catalog)
  )
    return
  context = next ? { workspaceId: next.workspaceId, displayName: next.displayName } : null
  return refresh(false)
}
export function setup(ctx: PanelContext) {
  ctx.subscriptions.push(
    on('workspace.changed', (e) => focus(e.context)),
    on('workspace.created', () => refresh()),
    on('workspace.removed', () => refresh()),
  )
  const initial = focusVersion
  void host
    .call('workspace.readContext')
    .catch(() => null)
    .then((c) => {
      if (initial === focusVersion) return focus(c)
    })
  return () => {
    generation++
    focusVersion++
  }
}
function selectBot(name: string) {
  set(draft, '')
  if (!name) return follow()
  set(bot, name)
  return choose(
    read(catalog)?.defaults?.find((b) => b.name === name)?.project ??
      read(profiles).find((p) => p.name === name)?.project ??
      '',
  )
}
function save(name: string, id: string) {
  update(profiles, (old) => [...old.filter((p) => p.name !== name), { name, project: id }])
  set(bot, name)
  set(draft, '')
}
function items(path: string, filter: string): TreeItem[] {
  const map = read(folders)
  return (map.get(path) ?? []).flatMap<TreeItem>(({ name, dir }) => {
    const key = path ? path + '/' + name : name
    const children = dir && map.has(key) ? items(key, filter) : undefined
    if (filter && !key.toLowerCase().includes(filter) && !children?.length) return []
    if (dir)
      return [
        {
          key,
          label: name,
          icon: 'folder' as const,
          ...(children
            ? { children, description: children.length ? '' : 'Empty' }
            : { hasChildren: true }),
        },
      ]
    return [{ key, label: name, icon: 'file' as const }]
  })
}
function isFile(key: string) {
  const i = key.lastIndexOf('/')
  return (
    read(folders)
      .get(key.slice(0, Math.max(0, i)))
      ?.find((e) => e.name === key.slice(i + 1))?.dir === false
  )
}
function select(key: string) {
  previewVersion++
  set(selected, isFile(key) ? key : '')
  set(preview, null)
}
async function act(open: boolean) {
  const version = generation,
    request = ++previewVersion
  const path = read(selected)
  if (!path) return
  set(message, '')
  try {
    if (open) {
      await plugin.request('files.open', target(path))
      return
    }
    const { text } = await plugin.request('files.preview', target(path))
    if (version === generation && request === previewVersion)
      set(preview, text ?? 'Preview unavailable for this file.')
  } catch {
    if (version === generation && request === previewVersion)
      set(message, 'Couldn’t read the file. Refresh and try again.')
  }
}

function fileBrowser() {
  const filter = read(query).trim().toLowerCase(),
    nodes = items('', filter)
  const file = read(selected),
    text = read(preview)
  return (
    <>
      <Input
        label="Filter loaded files"
        labelHidden
        type="search"
        placeholder="Filter loaded files"
        value={read(query)}
        onChange={(v) => {
          select('')
          set(query, v)
        }}
      />
      {file && (
        <Stack gap="xs">
          <Text size="xs">{file}</Text>
          <Row gap="xs" wrap>
            <Button size="sm" onPress={() => act(false)}>
              Preview
            </Button>
            {!read(snapshot) && (
              <Button size="sm" onPress={() => act(true)}>
                Open in editor
              </Button>
            )}
            <IconButton
              icon="close"
              label="Clear selection"
              variant="ghost"
              onPress={() => select('')}
            />
          </Row>
          {text !== null && <CodeView code={text || 'Empty file'} wrap maxHeight="sm" />}
        </Stack>
      )}
      {!read(folders).has('') ? (
        <Spinner label="Loading files" />
      ) : nodes.length ? (
        <Tree
          label="Files"
          items={nodes}
          selected={file || undefined}
          expanded={filter ? [...read(folders).keys()].filter(Boolean) : read(expanded)}
          maxHeight="lg"
          onToggle={({ key, expanded: open }) => {
            update(expanded, (keys) => (open ? [...keys, key] : keys.filter((k) => k !== key)))
            if (open && !read(folders).has(key)) return load(key)
          }}
          onSelect={({ key }) => select(key)}
          onAction={({ key }) => {
            select(key)
            return act(false)
          }}
        />
      ) : (
        <Text muted>{filter ? 'No matches in loaded folders.' : 'No files to show.'}</Text>
      )}
    </>
  )
}

export default function Panel() {
  const data = read(catalog),
    id = read(project),
    tree = currentTree(),
    name = read(bot),
    adding = name === '+'
  const defaults = data?.defaults ?? []
  const active = defaults.find((b) => b.name === name)
  const bots = [
      ...defaults,
      ...read(profiles).filter((p) => !defaults.some((b) => b.name === p.name)),
    ],
    choices = treesFor(id)
  const saved = !!name && !adding && name !== '*' && !active
  const projects =
    data?.projects.filter((p) => !active || p.id === active.project || p.id === active.secondary) ??
    []
  return (
    <Stack gap="sm">
      <Row justify="between">
        <Text muted size="xs">
          {active
            ? projects.find((p) => p.id === id)?.name
            : saved
              ? 'Saved project'
              : 'Local files'}
        </Text>
        {saved && (
          <IconButton
            icon="remove"
            label="Forget bot"
            variant="ghost"
            onPress={() => {
              update(profiles, (list) => list.filter((p) => p.name !== name))
              return follow()
            }}
          />
        )}
        {active && (
          <IconButton
            icon="settings"
            variant="ghost"
            label="Choose another project"
            onPress={() => selectBot('*')}
          />
        )}
        <IconButton icon="refresh" label="Refresh" variant="ghost" onPress={() => refresh()} />
      </Row>
      {read(message) && <Text>{read(message)}</Text>}
      {!data ? (
        !read(message) && <Spinner label="Loading projects" />
      ) : (
        <>
          {defaults.length > 0 && (
            <Row gap="xs" wrap>
              {defaults.map((b) => (
                <Button
                  key={b.folder}
                  size="sm"
                  variant={active === b ? 'solid' : 'ghost'}
                  onPress={() => selectBot(b.name)}
                >
                  {b.name}
                </Button>
              ))}
            </Row>
          )}
          {!active && (
            <Select
              label="Bot"
              value={name || '-'}
              options={[
                { value: '-', label: 'Follow workspace' },
                { value: '*', label: 'Manual project' },
                ...bots.map((b) => ({ label: b.name, value: b.name })),
                { value: '+', label: 'Add bot…' },
              ]}
              onChange={(v) => selectBot(v === '-' ? '' : v)}
            />
          )}
          {adding && (
            <Input
              label="Bot name"
              maxLength={80}
              value={read(draft)}
              onChange={(v) => set(draft, v)}
            />
          )}
          {(!active || active.secondary) && (
            <Select
              label="Project"
              value={id || '-'}
              options={[
                ...(!active ? [{ value: '-', label: 'Choose a project' }] : []),
                ...projects.map((p) => ({ label: p.name, value: p.id })),
              ]}
              onChange={(v) => {
                const next = v === '-' ? '' : v
                if (saved && next) save(name, next)
                if (!name || (!next && saved)) set(bot, '*')
                return choose(next)
              }}
            />
          )}
          {adding && (
            <Button
              disabled={
                !id ||
                !read(draft).trim() ||
                ['+', '-', '*', ...bots.map((b) => b.name)].includes(read(draft).trim())
              }
              onPress={() => save(read(draft).trim(), id)}
            >
              Save bot
            </Button>
          )}
          {data.truncated && <Text muted>Orca returned a partial workspace list.</Text>}
          {!id ? (
            <Text muted>
              {data.projects.length
                ? 'Choose a project or add a bot to remember its project.'
                : 'No local projects available.'}
            </Text>
          ) : !choices.length ? (
            <Text muted>No local worktrees available.</Text>
          ) : (
            <>
              <Select
                label="Branch / worktree"
                value={tree || '-'}
                options={[
                  ...(!tree ? [{ value: '-', label: 'Choose a worktree' }] : []),
                  ...(read(main) ? [{ value: '@main', label: 'main · Read-only snapshot' }] : []),
                  ...choices.map((t) => ({
                    value: t.id,
                    label:
                      [
                        t.name,
                        t.branch?.replace(/^refs\/heads\//, '') || (t.git ? 'Detached HEAD' : ''),
                      ]
                        .filter((v, i, a) => v && a.indexOf(v) === i)
                        .join(' · ') || 'Folder',
                  })),
                ]}
                onChange={(v) => choose(id, v)}
              />
              {read(snapshot) && (
                <Text muted size="xs">
                  Local main · {read(main).slice(0, 8)} · Read only
                </Text>
              )}
              {tree && fileBrowser()}
            </>
          )}
        </>
      )}
    </Stack>
  )
}
