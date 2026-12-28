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
