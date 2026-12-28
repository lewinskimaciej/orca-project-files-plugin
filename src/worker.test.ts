import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdtempSync, realpathSync, writeFileSync, symlinkSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { directoryCache, register } from './worker'
import type { OrcaWorkerApi } from 'orca/worker'
import { scope, type Row } from './scope'
const folder = 'folder:123'
const home = { id: folder, bot: 'Writer', active: true, home: true }
const bot = { folder, name: 'Writer', displayName: 'Writer', project: 'p' }
function fixture(path: string) {
  return {
    default: (api: OrcaWorkerApi) =>
      register(
        api,
        async () => [home, { id: 'work', path, bot: null }],
        () => [bot],
      ),
  }
}
test('checks local project membership, rejects escapes and protects previews', async () => {
  const root = mkdtempSync(realpathSync(tmpdir()) + '/files-')
  try {
    const path = root + '/sample'
    mkdirSync(path)
    writeFileSync(path + '/note.md', 'hello')
    writeFileSync(path + '/other.md', 'password = example')
    writeFileSync(path + '/.env', 'fixture')
    writeFileSync(path + '/large.md', 'a'.repeat(17000))
    writeFileSync(path + '/binary.md', 'a\0b')
    symlinkSync(root, path + '/escape')
    symlinkSync(path + '/note.md', path + '/link')
    const local = {
      id: 'a',
      projectId: 'p',
      hostId: 'local',
      kind: 'worktree',
      name: 'Sample',
      path,
      branch: 'main',
    }
    const host = mockHost({
      results: {
        'workspace.readContext': {
          workspaceId: folder,
          displayName: 'Writer',
          branch: '',
          terminals: [],
        },
        'workspace.list': {
          workspaces: [
            local,
            { ...local, id: 'remote', hostId: 'ssh:other' },
            { ...local, id: 'unknown', hostId: null },
          ],
          truncated: false,
        },
        'project.list': {
          projects: [{ id: 'p', kind: 'git', hostId: 'local', path, name: 'Sample' }],
          truncated: false,
        },
        'editor.open': { opened: true },
      },
    })
    const worker = await mountWorker(fixture(path), { host })
    const target = { folder, branch: 'main', project: 'p', id: 'a', path: 'note.md' }
    assert.equal((await worker.request('files.view', { paths: [] }))?.options.length, 1)
    const files = await worker.request('files.list', { ...target, path: '' })
    assert.deepEqual(
      files.entries.map((e) => e.name),
      ['binary.md', 'large.md', 'note.md', 'other.md'],
    )
    assert.deepEqual(await worker.request('files.preview', target), { text: 'hello' })
    for (const path of ['binary.md', 'other.md', 'large.md'])
      assert.deepEqual(await worker.request('files.preview', { ...target, path }), { text: null })
    for (const path of [
      '../note.md',
      '/note.md',
      'link',
      'escape/sample/note.md',
      '.env',
      'a\\b',
      './note.md',
      'a//note.md',
    ])
      await assert.rejects(worker.request('files.open', { ...target, path }))
    for (const id of ['remote', 'unknown'])
      await assert.rejects(worker.request('files.open', { ...target, id }))
    await assert.rejects(worker.request('files.open', { ...target, project: 'wrong' }))
    assert.deepEqual(host.callsOf('editor.open'), [])
    await worker.request('files.open', target)
    assert.deepEqual(host.callsOf('editor.open'), [{ workspaceId: 'a', path: 'note.md' }])
    host.respond('workspace.list', { workspaces: [], truncated: false })
    await assert.rejects(worker.request('files.preview', target))
    await worker.deactivate()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

import { execFileSync } from 'node:child_process'
import { bindings } from './defaults'

test('local defaults accept only private, unique project mappings', () => {
  const root = mkdtempSync(realpathSync(tmpdir()) + '/mapping-')
  try {
    const file = root + '/bots.json'
    const projects = [
      { id: 'one', name: 'Notebook' },
      { id: 'two', name: 'Site' },
    ]
    const basic = {
      name: 'Writer',
      displayName: 'Writer',
      folder: 'folder:123',
      ids: ['one'],
      secondary: ['two'],
    }
    writeFileSync(file, JSON.stringify([basic]), { mode: 0o600 })
    assert.deepEqual(bindings(projects, file), [
      {
        name: 'Writer',
        displayName: 'Writer',
        folder: 'folder:123',
        project: 'one',
        secondary: 'two',
      },
    ])
    writeFileSync(file, JSON.stringify([{ ...basic, ids: ['one', 'two'] }]))
    assert.deepEqual(bindings(projects, file), [])
    symlinkSync(file, root + '/link')
    assert.deepEqual(bindings(projects, root + '/link'), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('local main uses committed tree objects, rejects links and never opens a snapshot', async () => {
  const path = mkdtempSync(realpathSync(tmpdir()) + '/snapshot-')
  const git = (...args: string[]) =>
    execFileSync('/usr/bin/git', args, {
      cwd: path,
      env: { PATH: '/usr/bin:/bin', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
      .toString()
      .trim()
  try {
    git('init', '-b', 'main')
    mkdirSync(path + '/docs')
    writeFileSync(path + '/docs/a b.md', 'committed')
    writeFileSync(path + '/docs/other.txt', 'password = sample')
    writeFileSync(path + '/.env', 'fixture')
    symlinkSync('docs/a b.md', path + '/link.md')
    git('add', '.')
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'Fixture')
    writeFileSync(path + '/docs/a b.md', 'uncommitted')
    const host = mockHost({
      results: {
        'workspace.readContext': {
          workspaceId: folder,
          displayName: 'Writer',
          branch: '',
          terminals: [],
        },
        'workspace.list': {
          workspaces: [
            {
              id: 'draft',
              name: 'Notebook',
              kind: 'worktree',
              hostId: 'local',
              projectId: 'p',
              branch: 'feature/story',
              path,
            },
          ],
          truncated: false,
        },
        'project.list': {
          projects: [{ id: 'p', name: 'Notebook', path, kind: 'git', hostId: 'local' }],
          truncated: false,
        },
      },
    })
    const worker = await mountWorker(fixture(path), { host })
    const target = { folder, branch: 'feature/story', project: 'p', id: 'draft' }
    const snapshot = git('rev-parse', 'main')
    assert.equal((await worker.request('files.view', { paths: [] }))?.target.snapshot, snapshot)
    const pinned = { ...target, snapshot }
    assert.deepEqual((await worker.request('files.list', { ...pinned, path: '' })).entries, [
      { name: 'docs', dir: true },
    ])
    assert.equal(
      (await worker.request('files.list', { ...pinned, path: 'docs' })).entries.length,
      2,
    )
    const note = { ...pinned, path: 'docs/a b.md' }
    assert.deepEqual(await worker.request('files.preview', note), { text: 'committed' })
    assert.deepEqual(await worker.request('files.preview', { ...target, path: note.path }), {
      text: 'uncommitted',
    })
    for (const path of ['link.md', 'docs/other.txt'])
      assert.deepEqual(await worker.request('files.preview', { ...pinned, path }), { text: null })
    await assert.rejects(worker.request('files.open', note))
    await assert.rejects(worker.request('files.list', { ...pinned, path: '../docs' }))
    await assert.rejects(worker.request('files.preview', { ...note, snapshot: 'f'.repeat(40) }))
    git('add', 'docs/a b.md')
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-m',
      'Move main',
    )
    await assert.rejects(worker.request('files.preview', note))
    const moved = await worker.request('files.view', { previous: note, paths: ['docs'] })
    assert.equal(moved?.target.snapshot, git('rev-parse', 'main'))
    assert.equal(moved?.dirs.length, 1)
    assert.deepEqual(host.callsOf('editor.open'), [])
    await worker.deactivate()
  } finally {
    rmSync(path, { recursive: true, force: true })
  }
})

test('only the active bot’s checkouts, latest worker across projects, focused first', () => {
  const rows: Row[] = [
    home,
    { id: 'base', path: '/base', bot: null },
    { id: 'other', path: '/other', bot: 'Artist', status: 'working', time: 99 },
    { id: 'one', path: '/one', bot: 'Writer', status: 'working', time: 2 },
    { id: 'two', path: '/two', bot: 'Writer', status: 'working', time: 4 },
    { id: 'orphan', path: '/orphan', bot: null },
    { id: 'released', path: '/released', bot: 'Writer', released: true },
  ]
  const trees = rows.slice(1).map((r) => ({
    name: r.id,
    id: r.id,
    root: r.path!,
    project: r.id === 'two' ? 'q' : 'p',
    primary: r.id === 'base',
    branch: r.id === 'base' ? 'main' : r.id,
  }))
  const profiles = [{ ...bot, secondary: 'q' }]
  const picked = scope(rows, profiles, trees, folder)!
  assert.deepEqual(
    picked.trees.map((t) => t.id),
    ['base', 'one', 'two'],
  )
  assert.equal(picked.preferred, 'two')
  assert.equal(scope(rows, profiles, trees, 'other'), null)
  assert.equal(scope([...rows, { ...home, id: 'dupe' }], profiles, trees), null)
  const focused = rows.map((r) => ({ ...r, active: r.id === 'one' }))
  assert.equal(scope(focused, profiles, trees, 'one')?.preferred, 'one')
  assert.equal(
    scope(
      rows.map((r) => ({ ...r, status: 'inactive' })),
      profiles,
      trees,
    )?.preferred,
    '',
  )
  assert.equal(scope([], profiles, trees), null)
})
test('warm listings reuse metadata, manual refresh bypasses cache, changes invalidate', () => {
  const root = mkdtempSync(realpathSync(tmpdir()) + '/cache-')
  try {
    const list = directoryCache()
    const target = { folder, id: 'a', branch: 'main', project: 'p', path: '' }
    const cold = list(root, target)
    assert.equal(list(root, target), cold)
    assert(list(root, target, true) !== cold)
    writeFileSync(root + '/added.md', 'text')
    const added = list(root, target)
    assert.deepEqual(added.entries, [{ name: 'added.md', dir: false }])
    assert(list(root, { ...target, folder: 'folder:another' }) !== added)
    rmSync(root + '/added.md')
    assert.deepEqual(list(root, target).entries, [])
    for (let i = 0; i < 49; i++) list(root, { ...target, id: String(i) })
    assert(list(root, target) !== added)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('quiet refresh keeps an explicit checkout, rejects another bot, invalidates a deleted folder and a changed file', async () => {
  const root = mkdtempSync(realpathSync(tmpdir()) + '/session-')
  try {
    const active = root + '/topic'
    mkdirSync(active)
    mkdirSync(active + '/docs')
    writeFileSync(active + '/docs/note.md', 'before')
    const base = {
      name: 'Base',
      id: 'base',
      hostId: 'local',
      kind: 'worktree',
      projectId: 'p',
      branch: 'main',
      path: root,
    }
    const host = mockHost({
      results: {
        'workspace.readContext': {
          workspaceId: folder,
          displayName: 'Writer',
          branch: '',
          terminals: [],
        },
        'project.list': {
          projects: [{ id: 'p', name: 'Notebook', kind: 'git', hostId: 'local', path: root }],
          truncated: false,
        },
        'workspace.list': {
          workspaces: [
            base,
            { ...base, id: 'topic', name: 'Topic', path: active, branch: 'topic' },
          ],
          truncated: false,
        },
      },
    })
    const rows: Row[] = [
      home,
      { bot: null, path: root, id: 'base' },
      { bot: 'Writer', path: active, id: 'topic', status: 'working' },
    ]
    const worker = await mountWorker(
      {
        default: (api) =>
          register(
            api,
            async () => rows,
            () => [bot],
          ),
      },
      { host },
    )
    const initial = await worker.request('files.view', { paths: [] })
    assert.equal(initial?.key, 'topic')
    const previous = initial!.target
    const note = { ...previous, path: 'docs/note.md' }
    const warm = await worker.request('files.view', { previous, paths: ['docs'] })
    assert.equal(warm?.dirs.length, 2)
    assert.equal(host.callsOf('workspace.list').length, 2)
    assert.equal((await worker.request('files.preview', note)).text, 'before')
    writeFileSync(active + '/docs/note.md', 'after')
    assert.equal((await worker.request('files.preview', note)).text, 'after')
    assert.equal(
      (await worker.request('files.view', { previous, choice: 'base', paths: ['docs'] }))?.key,
      'base',
    )
    rmSync(active + '/docs', { recursive: true })
    assert.equal(
      (await worker.request('files.view', { previous, paths: ['docs'] }))?.dirs.length,
      1,
    )
    await assert.rejects(worker.request('files.open', note))
    rows[2].bot = 'Artist'
    await assert.rejects(worker.request('files.list', previous))
    assert.equal(
      (await worker.request('files.view', { previous, choice: 'topic', paths: [] }))?.key,
      'base',
    )
    await worker.deactivate()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
