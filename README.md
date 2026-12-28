# Project files

Browse a local project from Orca’s right sidebar while you chat. Expand a folder to load it. Select a file and choose **Preview** to read it in the sidebar, or **Open in editor** to ask Orca to open a tab. The plugin never calls `workspace.open`.

## Use it in a bot chat

On Orca desktop 1.4.324 or later for macOS, open **Project files** (folder icon) in the right sidebar. If the panel is hard to find after a local install, run `orca plugin open local.project-files --panel project-files --json`.

- A known bot opens its default project. Click a bot’s name to switch in one step. If a bot has a second project, use **Project** to switch temporarily. The gear lets you browse other local projects.
- **Branch / worktree** shows the checkout name and branch. A checked-out `main` comes first as the default. If no checkout has `main`, the panel tries a **read-only snapshot** of the local branch and shows its commit ID. A snapshot contains committed files only. It can’t open an editor tab. If neither source exists, the panel uses the primary checkout or the only available worktree.
- Expand folders as needed. Filter by path in loaded folders. Select a file and click **Preview**, or press Enter on the file. **Refresh** reloads the checkout list and tree, clears the selection and checks for a newer snapshot.

Orca exposes the focused workspace rather than a dedicated active-bot event. The panel first checks the bot folder ID, then the local workspace ID, then an exact display name. If Orca reports the same context for two chats, click the correct bot. The plugin can’t force a sidebar into a view that hides it.

## Install from a local folder

From the plugin folder, review the grants and request an install.

```sh
orca plugin inspect . --json
orca plugin install . --json
```

Only run the approval command Orca returns if you trust this version and its permissions. If plugins are disabled, turn them on in **Settings → Plugins**.

## Local defaults

Optional mappings live outside the plugin in `~/.config/orca-project-files/bots.json`. This file must belong to your account, with mode `0600`. It contains a JSON array. Each row has a bot `name`, `displayName`, `folder` (the `folder:…` worktree ID), `ids` (project and repository IDs for one project) and optional `secondary` IDs for a second project. Only unique matches in Orca’s local project list qualify. Paths in this file cannot grant access.

Without a mapping, choose **Manual project** or **Add bot…** to save a name and a project in Orca’s plugin state. Changing the project for a manually saved bot updates its mapping. **Forget bot** removes it.

## Access and limits

- **trusted-worker** runs Node.js with your account’s access. Orca’s grants do not sandbox its file access.
- **workspace:read** gives access to project and workspace metadata, including terminal metadata and change events. The plugin uses project and workspace lists and focus events. It does not read chat history or run the Orca CLI.
- **workspace:write** includes workspace changes, terminal focus and built-in commands. The plugin uses only `editor.open` on an explicit button press. Orca controls where that tab appears.
- Only uniquely identified local workspaces with a matching local project and canonical absolute paths are eligible. Remote and unknown hosts, symlinks, hard-linked files and common credential paths are blocked. The worker rechecks membership and path components on every request. Use trusted checkouts. A concurrent filesystem change can still race Orca opening a file.
- The tree shows up to 300 entries per folder, directories first. Preview accepts selected UTF-8 source and text formats up to 16 KiB. It screens names and content for common secrets. Screening can miss sensitive data or hide harmless files. Preview only files you trust.
- For a snapshot, the worker invokes `/usr/bin/git` directly to read the selected primary repository’s local `main` ref, trees and blobs. It disables lazy fetches and transport protocols. A regular local `.git` directory and Git with `--no-lazy-fetch` support are required. If the ref moves, refresh before continuing.
- No network calls, terminal control, checkout changes, file edits or background indexing.

## Development

Source repository [lewinskimaciej/orca-project-files-plugin](https://github.com/lewinskimaciej/orca-project-files-plugin). Orca derives the publisher from the repository owner for Git installs (`lewinskimaciej.project-files`) and uses `local.project-files` for folders.

No runtime packages or build step. Run from the source repository root with TypeScript and `@types/node` available locally for type checking. Keep development dependencies out of the folder you load.

```sh
orca plugin types . --json
tsc -p .
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin inspect . --json
```

Tests use synthetic bots and disposable files. Check scenarios use the bundled sample folder. With Orca hidden or minimized, run `orca plugin shot . --scenario project --json` or replace `project` with `manual`.
