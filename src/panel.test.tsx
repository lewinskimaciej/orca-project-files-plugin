import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
const a = { id: 'draft', name: 'Notebook', project: 'p', branch: 'draft', primary: true }
const b = { ...a, id: 'b', project: 'q', branch: 'trunk', name: 'Site' }
const catalog = {
  projects: [
    { id: 'p', name: 'Notebook' },
    { id: 'q', name: 'Site' },
  ],
  trees: [a, { ...a, id: 'm', branch: 'main', primary: false }, b],
  truncated: false,
}
const bots = [
  { name: 'Writer', project: 'p' },
  { name: 'Illustrator', project: 'q' },
]
const context = (displayName: string) => ({
  workspaceId: 'bot-' + displayName,
  displayName,
  branch: '',
  terminals: [],
})
const branch = { label: 'Branch / worktree' },
  files = { label: 'Files' }
test('follows two saved bot names, resets worktrees and opens only on request', async () => {
  const opened: unknown[] = []
  const host = mockHost({
    results: { 'workspace.readContext': context('Writer') },
    requests: {
      'files.catalog': catalog,
      'files.list': ({ path, id }) => ({
        entries: path ? [{ name: id + '.md', dir: false }] : [{ name: 'docs', dir: true }],
        more: false,
      }),
      'files.preview': { text: 'hello' },
      'files.open': (target) => {
        opened.push(target)
        return { opened: true }
      },
    },
  })
  const view = await mount(panel, { host, persisted: { plugin: { bots } } })
  assert.equal(view.valueOf(branch), 'm')
  await view.expand(files, 'docs')
  await view.selectItem(files, 'docs/m.md')
  await view.press({ text: 'Preview' })
  assert.deepEqual(opened, [])
  await view.press({ text: 'Open in editor' })
  assert.deepEqual(opened, [{ project: 'p', id: 'm', path: 'docs/m.md' }])
  await view.select(branch, 'draft')
  assert.equal(view.find({ text: 'Preview' }), null)
  await view.emit('workspace.changed', { context: context('Illustrator') })
  assert.equal(view.valueOf(branch), 'b')
  await view.emit('workspace.changed', { context: context('Writer') })
  assert.equal(view.valueOf(branch), 'm')
  await view.select({ label: 'Bot' }, 'Illustrator')
  assert.equal(view.valueOf(branch), 'b')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})
test('manual project selection, unavailable folder, focus by exact workspace ID', async () => {
  const view = await mount(panel, {
    host: mockHost({
      results: { 'workspace.readContext': null },
      requests: {
        'files.catalog': catalog,
        'files.list': () => {
          throw Error('missing')
        },
      },
    }),
  })
  await view.select({ label: 'Project' }, 'q')
  assert.ok(view.find({ text: /Couldn’t read/ }))
  await view.emit('workspace.changed', { context: { ...context('Other'), workspaceId: 'draft' } })
  assert.equal(view.valueOf(branch), 'm')
  await view.unmount()
})
test('save a manual bot, filter loaded files, clear the binding', async () => {
  const view = await mount(panel, {
    host: mockHost({
      results: { 'workspace.readContext': null },
      requests: {
        'files.catalog': catalog,
        'files.list': { entries: [{ name: 'example.md', dir: false }], more: false },
      },
    }),
  })
  await view.select({ label: 'Bot' }, '+')
  await view.type({ label: 'Bot name' }, 'Writer')
  await view.select({ label: 'Project' }, 'p')
  await view.press({ text: 'Save bot' })
  assert.deepEqual(view.persisted.plugin.bots, [bots[0]])
  await view.type({ label: 'Filter loaded files' }, 'absent')
  assert.ok(view.find({ text: /No matches/ }))
  await view.press({ label: 'Forget bot' })
  assert.deepEqual(view.persisted.plugin.bots, [])
  await view.unmount()
})
test('a late folder response cannot replace the next bot’s tree', async () => {
  let finish!: (value: { entries: { name: string; dir: boolean }[]; more: boolean }) => void
  const delayed = new Promise<{ entries: { name: string; dir: boolean }[]; more: boolean }>(
    (resolve) => {
      finish = resolve
    },
  )
  const view = await mount(panel, {
    host: mockHost({
      results: { 'workspace.readContext': context('Writer') },
      requests: {
        'files.catalog': catalog,
        'files.list': ({ path, id }) =>
          path
            ? delayed
            : {
                entries: [
                  { name: 'docs', dir: true },
                  { name: id + '.md', dir: false },
                ],
                more: false,
              },
      },
    }),
    persisted: { plugin: { bots } },
  })
  const expanding = view.expand(files, 'docs')
  await Promise.resolve()
  const switching = view.emit('workspace.changed', { context: context('Illustrator') })
  await Promise.resolve()
  finish({ entries: [{ name: 'stale.md', dir: false }], more: false })
  await Promise.all([expanding, switching])
  const snapshot = JSON.stringify(view.tree())
  assert(snapshot.includes('b.md'))
  assert(!snapshot.includes('stale.md'))
  await view.unmount()
})

test('folder ID takes precedence, a secondary project is temporary, snapshot stays in chat', async () => {
  const folder = 'folder:11111111-2222-4333-8444-555555555555'
  const defaults = [
    { folder, name: 'Writer', displayName: 'Writer', project: 'p', secondary: 'q' },
    {
      folder: 'folder:77777777-1111-4333-8444-555555555555',
      name: 'Artist',
      displayName: 'Artist',
      project: 'q',
    },
  ]
  const commit = 'a'.repeat(40)
  const host = mockHost({
    results: { 'workspace.readContext': { ...context('Artist'), workspaceId: folder } },
    requests: {
      'files.catalog': {
        ...catalog,
        defaults,
        trees: [
          { ...a, git: true, branch: 'refs/heads/feature/story' },
          { ...b, branch: 'refs/heads/main', git: true },
        ],
      },
      'files.main': { commit },
      'files.list': { entries: [{ name: 'readme.md', dir: false }], more: false },
      'files.preview': (target) => {
        assert.equal(target.snapshot, commit)
        return { text: 'Snapshot text' }
      },
    },
  })
  const view = await mount(panel, { host })
  assert.equal(view.valueOf(branch), '@main')
  await view.activateItem(files, 'readme.md')
  assert(JSON.stringify(view.tree()).includes('Snapshot text'))
  assert.equal(view.find({ text: 'Open in editor' }), null)
  await view.select(branch, 'draft')
  assert(JSON.stringify(view.tree()).includes('Notebook · feature/story'))
  await view.selectItem(files, 'readme.md')
  assert(view.find({ text: 'Open in editor' }))
  await view.select({ label: 'Project' }, 'q')
  assert.equal(view.valueOf(branch), 'b')
  await view.press({ text: 'Writer' })
  assert.equal(view.valueOf(branch), '@main')
  await view.emit('workspace.changed', { context: null })
  await view.press({ text: 'Artist' })
  assert.equal(view.valueOf(branch), 'b')
  await view.emit('workspace.changed', {
    context: { ...context('Bot home'), workspaceId: folder.slice(7) },
  })
  assert.equal(view.valueOf(branch), '@main')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  await view.unmount()
})
