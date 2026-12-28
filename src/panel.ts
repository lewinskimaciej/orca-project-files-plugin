import type { PluginEvents } from 'orca'
import type { Entry, View } from './protocol'
import { markup } from './style'

document.body.innerHTML = markup
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const tree = get('tree'),
  note = get('note'),
  picker = get<HTMLSelectElement>('worktrees'),
  filter = get<HTMLInputElement>('filter'),
  preview = get('preview')
const text = get('text'),
  open = get<HTMLButtonElement>('open'),
  bot = get('bot')
let view: View | null = null,
  choice: string | undefined,
  selected = '',
  epoch = 0,
  selection = 0,
  focused = '',
  lastCheck = 0
let folders = new Map<string, Entry[]>()
const follow = get<HTMLInputElement>('auto'),
  dotfiles = get<HTMLInputElement>('hidden')
get('settings').setAttribute('popovertarget', 'preferences')
const expanded = new Set<string>(),
  pending = new Set<string>()

// The frame receives live theme tokens from Orca. Editor preferences are a separate stream.
function applyTypography(font: PluginEvents['editor.typography.changed']) {
  const style = text.style
  style.setProperty('--editor-family', font.cssFontFamily)
  style.setProperty('--editor-size', font.fontSize + 'px')
  style.setProperty('--editor-weight', font.fontWeight)
  const height = font.lineHeight
  style.setProperty(
    '--editor-height',
    height <= 0 ? 'normal' : height < 4 ? String(height) : height + 'px',
  )
  style.setProperty('--editor-ligatures', font.fontLigatures ? 'normal' : 'none')
  style.setProperty('--editor-wrap', font.wordWrap === 'on' ? 'pre-wrap' : 'pre')
}
let editorUpdated = false
orca.on('editor.typography.changed', (font) => {
  editorUpdated = true
  applyTypography(font)
})
if (orca.host.has('editor.readTypography')) {
  void orca.host
    .call('editor.readTypography')
    .then((font) => {
      if (!editorUpdated) applyTypography(font)
    })
    .catch(() => {
      /* The frame's monospace theme token remains available. */
    })
}

function status(element: HTMLElement, message: string, state?: 'error' | 'info') {
  if (state) element.dataset.state = state
  else delete element.dataset.state
  element.textContent = message
}
function searchVisible(visible: boolean) {
  filter.hidden = !visible
  get('search').setAttribute('aria-pressed', String(visible))
}
function select(path: string) {
  selection++
  selected = path
  preview.hidden = !path
  status(text, '')
  get('path').textContent = path
  get('path').title = path
  open.hidden = !!view?.target.snapshot
}
function clear() {
  view = null
  choice = undefined
  folders.clear()
  expanded.clear()
  pending.clear()
  select('')
  filter.value = ''
  searchVisible(false)
  tree.replaceChildren()
  picker.replaceChildren()
  bot.textContent = ''
  bot.title = ''
  picker.title = ''
  follow.checked = true
  follow.disabled = true
  status(note, '')
}
function icon(name: string) {
  const svg = get<HTMLTemplateElement>('icons').content.querySelector('svg.' + name)!
  return svg.cloneNode(true)
}
function render() {
  const top = tree.scrollTop
  const query = filter.value.trim().toLowerCase()
  const fragment = document.createDocumentFragment()
  const oldFocus =
    document.activeElement instanceof HTMLElement ? document.activeElement.dataset.path : undefined
  function append(dir: string, depth: number) {
    for (const item of folders.get(dir) ?? []) {
      if (!dotfiles.checked && item.name.startsWith('.')) continue
      const path = dir ? dir + '/' + item.name : item.name
      if (
        query &&
        !path.toLowerCase().includes(query) &&
        ![...folders.keys()].some(
          (k) =>
            (k === path || k.startsWith(path + '/')) &&
            folders.get(k)?.some((e) => (k + '/' + e.name).toLowerCase().includes(query)),
        )
      )
        continue
      const row = document.createElement('button')
      row.className = 'row'
      row.dataset.path = path
      row.style.setProperty('--depth', String(depth))
      row.title = path
      row.setAttribute('role', 'treeitem')
      row.setAttribute('aria-level', String(depth + 1))
      row.setAttribute('aria-selected', String(selected === path))
      const visible = (!!query && folders.has(path)) || expanded.has(path)
      if (item.dir) row.setAttribute('aria-expanded', String(visible))
      row.append(
        icon(item.dir ? 'arrow' : 'spacer'),
        icon(item.dir ? (visible ? 'folderOpen' : 'folder') : 'file'),
      )
      const label = document.createElement('span')
      label.textContent = item.name
      row.append(label)
      row.onclick = () => (item.dir ? toggle(path) : show(path))
      fragment.append(row)
      if (item.dir && visible) append(path, depth + 1)
    }
  }
  append('', 0)
  tree.replaceChildren(fragment)
  if (!tree.childElementCount && view)
    tree.textContent = query ? 'No matching files' : 'This folder is empty.'
  tree.scrollTop = top
  if (oldFocus)
    Array.from(tree.querySelectorAll<HTMLElement>('button'))
      .find((b) => b.dataset.path === oldFocus)
      ?.focus({ preventScroll: true })
}
async function toggle(path: string) {
  if (!view) return
  if (expanded.delete(path)) {
    for (const key of folders.keys())
      if (key === path || key.startsWith(path + '/')) {
        folders.delete(key)
        expanded.delete(key)
      }
    if (selected.startsWith(path + '/')) select('')
    render()
    return
  }
  expanded.add(path)
  render()
  if (folders.has(path) || pending.has(path)) return
  if (folders.size + pending.size >= 25) {
    expanded.delete(path)
    status(note, 'Collapse folders to load more.')
    render()
    return
  }
  const version = epoch
  pending.add(path)
  try {
    const result = await orca.plugin.request('files.list', { ...view.target, path })
    if (version !== epoch || !expanded.has(path)) return
    folders.set(path, result.entries)
    if (result.more) status(note, 'Showing the first 300 entries.')
  } catch {
    if (version !== epoch) return
    expanded.delete(path)
    status(note, 'Folder unavailable. Refresh to try again.', 'error')
  } finally {
    if (version === epoch) {
      pending.delete(path)
      render()
    }
  }
}
async function show(path: string, editor = false) {
  if (!view || !path) return
  const target = { ...view.target, path }
  const version = epoch
  if (!editor && selected !== path) {
    select(path)
    render()
  }
  const ticket = ++selection
  try {
    if (editor) {
      if (!target.snapshot) await orca.plugin.request('files.open', target)
      return
    }
    const result = await orca.plugin.request('files.preview', target)
    if (version === epoch && ticket === selection)
      status(
        text,
        result.text === null ? 'Preview unavailable.' : result.text || 'Empty file',
        result.text ? undefined : 'info',
      )
  } catch {
    if (version === epoch && ticket === selection)
      status(text, 'File unavailable. Refresh to try again.', 'error')
  }
}
function contains(path: string, dir: boolean) {
  const i = path.lastIndexOf('/')
  return folders
    .get(path.slice(0, Math.max(0, i)))
    ?.some((e) => e.name === path.slice(i + 1) && e.dir === dir)
}
async function refresh(force = false, requested = choice) {
  const version = ++epoch
  lastCheck = Date.now()
  const previous = view?.target
  pending.clear()
  const paths = [...expanded]
  if (selected.includes('/')) paths.push(selected.slice(0, selected.lastIndexOf('/')))
  try {
    const next = await orca.plugin.request('files.view', {
      ...(previous ? { previous } : {}),
      ...(requested ? { choice: requested } : {}),
      paths,
      force,
    })
    if (version !== epoch) return
    if (!next) {
      clear()
      status(note, 'Open a bot chat to browse its files.')
      return
    }
    const same =
      previous &&
      previous.folder === next.target.folder &&
      previous.project === next.target.project &&
      previous.id === next.target.id &&
      previous.branch === next.target.branch &&
      previous.snapshot === next.target.snapshot
    const explicit = previous?.folder === next.target.folder && next.key === requested
    if (!same) {
      clear()
      tree.scrollTop = 0
    }
    const changed = !same || JSON.stringify([...folders]) !== JSON.stringify(next.dirs)
    const menuChanged = !same || JSON.stringify(view?.options) !== JSON.stringify(next.options)
    view = next
    choice = explicit ? requested : undefined
    folders = new Map(next.dirs)
    for (const path of expanded) if (!folders.has(path)) expanded.delete(path)
    status(note, next.more ? 'Some entries are hidden.' : '')
    bot.textContent = next.bot
    bot.title = next.bot
    follow.disabled = false
    follow.checked = !choice
    if (menuChanged) picker.replaceChildren(...next.options.map((o) => new Option(o.label, o.key)))
    picker.value = next.key
    picker.title = picker.selectedOptions[0]?.text ?? ''
    if (selected && !contains(selected, false)) select('')
    if (changed) render()
    if (selected) await show(selected)
  } catch {
    if (version !== epoch) return
    clear()
    status(note, 'Couldn’t verify this workspace. Try refreshing.', 'error')
  }
}
function focus(context: { workspaceId?: string; displayName: string; branch: string } | null) {
  const key = JSON.stringify([context?.workspaceId, context?.displayName, context?.branch])
  if (key === focused) {
    if (!context?.workspaceId) revisit()
    return
  }
  focused = key
  clear()
  void refresh()
}
function revisit() {
  if (focused && Date.now() - lastCheck > 750) void refresh()
}
picker.onchange = () => {
  const key = picker.value
  choice = key
  select('')
  folders.clear()
  expanded.clear()
  tree.replaceChildren()
  void refresh(false, key)
}
dotfiles.onchange = () => {
  if (!dotfiles.checked && selected.split('/').some((part) => part.startsWith('.'))) select('')
  render()
}
follow.onchange = () => {
  choice = follow.checked ? undefined : view?.key
  if (follow.checked) void refresh()
}
get('refresh').onclick = () => refresh(true)
get('close').onclick = () => {
  select('')
  render()
}
open.onclick = () => show(selected, true)
get('search').onclick = () => {
  searchVisible(!!filter.hidden)
  if (!filter.hidden) filter.focus()
  else {
    filter.value = ''
    render()
  }
}
filter.oninput = render
filter.onkeydown = (e) => {
  if (e.key === 'Escape') get('search').click()
}
get('collapse').onclick = () => {
  select('')
  expanded.clear()
  folders = new Map([['', folders.get('') ?? []]])
  render()
}
tree.onkeydown = (e) => {
  const row = e.target as HTMLElement
  if (!row.dataset.path) return
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const neighbor = e.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling
    if (neighbor instanceof HTMLElement) neighbor.focus()
  } else if (
    (e.key === 'ArrowRight' && row.ariaExpanded === 'false') ||
    (e.key === 'ArrowLeft' && row.ariaExpanded === 'true')
  )
    row.click()
}
orca.on('workspace.changed', (e) => focus(e.context))
orca.on('workspace.created', () => refresh(true))
orca.on('workspace.removed', () => refresh(true))
window.addEventListener('focus', revisit)
document.documentElement.addEventListener('pointerenter', revisit)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) revisit()
})
if (typeof IntersectionObserver !== 'undefined')
  new IntersectionObserver((entries) => {
    if (focused && entries[0].isIntersecting) revisit()
  }).observe(document.body)
void orca.host
  .call('workspace.readContext')
  .then((c) => {
    if (!focused) focus(c)
  })
  .catch(() => {
    if (!focused) focus(null)
  })
