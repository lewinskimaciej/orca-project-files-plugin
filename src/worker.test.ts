import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { mkdtempSync, realpathSync, writeFileSync, symlinkSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as main from './worker'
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
    const worker = await mountWorker(main, { host })
    const target = { project: 'p', id: 'a', path: 'note.md' }
    assert.equal((await worker.request('files.catalog')).trees.length, 1)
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
    const worker = await mountWorker(main, { host })
    const target = { project: 'p', id: 'draft' }
    const snapshot = git('rev-parse', 'main')
    assert.deepEqual(await worker.request('files.main', target), { commit: snapshot })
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
    assert.deepEqual(host.callsOf('editor.open'), [])
    await worker.deactivate()
  } finally {
    rmSync(path, { recursive: true, force: true })
  }
})
