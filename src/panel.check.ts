import { defineCheck } from 'orca/testing'
import { realpathSync } from 'node:fs'
const path = realpathSync('fixtures')
const results = {
  'workspace.readContext': {
    workspaceId: 'a',
    displayName: 'Writer',
    terminals: [],
    branch: 'draft',
  },
  'project.list': {
    projects: [{ id: 'p', hostId: 'local', name: 'Notebook', kind: 'git', path }],
    truncated: false,
  },
  'workspace.list': {
    workspaces: [
      {
        id: 'a',
        projectId: 'p',
        hostId: 'local',
        name: 'Notebook',
        kind: 'worktree',
        path,
        branch: 'main',
      },
    ],
    truncated: false,
  },
}
export default defineCheck({
  project: { results },
  manual: { results: { ...results, 'workspace.readContext': null } },
})
