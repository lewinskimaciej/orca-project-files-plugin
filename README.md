# Project files

Open **Project files** in the right sidebar of an Orca bot chat. Click a file to preview it in the sidebar. Use **Open in editor** for an editor tab. The plugin never opens a workspace.

The sidebar follows Orca’s current theme, including custom palettes. Previews follow the editor’s font, zoom, line height, ligatures and wrapping. Changing the theme leaves your selection and scroll position in place.

## Choose a checkout

The picker shows the current bot’s checkouts and its mapped project roots and main branches. A bot with two projects sees both in one list. Shared projects exclude other bots’ worker checkouts.

The panel prefers a focused checkout, then the bot’s most recently active working or waiting checkout. When idle it shows the primary project’s checked-out `main`, a read-only snapshot of local `main`, or the primary checkout. A manual choice lasts while the panel stays in that context and the checkout remains available. Snapshots show the commit ID and contain committed files only. If ownership is unclear, the panel shows no files.

Use **Settings** beside **Refresh** to follow the active worktree again or hide dotfiles. Expand folders on demand. Search filters loaded paths. **Refresh** bypasses the directory cache, checks the active bot and branch again, and keeps valid selections. Orca usually keeps the panel alive while hidden, so returning preserves the filter, scroll and expansion. Orca may discard the frame under memory pressure, after inactivity or during an update. A discarded frame starts fresh.

## Install from a local folder

From the plugin folder, review the grants and request an install.

```sh
orca plugin inspect . --json
orca plugin install . --json
```

Only run the approval command Orca returns if you trust this version and its permissions. If plugins are disabled, turn them on in **Settings → Plugins**.

## Local defaults

Local mappings live outside the plugin in `~/.config/orca-project-files/bots.json`. This file must belong to your account, with mode `0600`. It contains a JSON array. Each row has a bot `name`, `displayName`, `folder` (the `folder:…` worktree ID), `ids` (project and repository IDs for one project) and optional `secondary` IDs for a second project. Only unique matches in Orca’s local project list qualify. Paths in this file cannot grant access.

A mapping must match a unique local bot home. The plugin has no global project picker.

## Access and limits

- **trusted-worker** runs Node.js with your account’s access. Orca’s grants do not sandbox its file access.
- **workspace:read** gives access to project and workspace metadata, including terminal metadata and change events. The plugin cross-checks the focused workspace with the installed Orca CLI’s local `worktree ps` metadata. A fixed pipeline uses macOS `/usr/bin/jq` to discard agent and conversation fields before the worker receives the result. The plugin never logs or saves the CLI response. It needs Orca in `/Applications` and macOS with system jq.
- **workspace:write** includes workspace changes, terminal focus and built-in commands. The plugin uses only `editor.open` on an explicit button press. Orca controls where that tab appears.
- Only uniquely identified local workspaces with a matching local project and canonical absolute paths are eligible. Remote and unknown hosts, symlinks, hard-linked files and common credential paths are blocked. The worker rechecks membership and path components on every request. Use trusted checkouts. A concurrent filesystem change can still race Orca opening a file.
- The panel shows up to 24 expanded folders and 300 entries per folder. An in-memory cache holds up to 48 directory listings. It checks directory identity and timestamps or a snapshot commit on reuse. File contents stay out of the cache and off disk. Preview accepts selected UTF-8 source and text formats up to 16 KiB. It screens names and content for common secrets. Screening can miss sensitive data or hide harmless files. Preview only files you trust.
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

Run `node tests/themes.mjs` with Node 22.13+ and Ardia to check light, dark and custom palettes in a temporary blank tab. The test saves sample screenshots under `.orca/shots/` and leaves Orca’s settings alone.

Tests use synthetic bots and disposable files. Orca’s HTML frame uses its theme variables and the Files pane’s row measurements. The private Files widget, custom file icon packs and bundled fonts are unavailable to HTML panels. Orca’s check command validates this plugin but does not render an HTML scenario.
