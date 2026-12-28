# Project files

Browse a local project from Orca’s right sidebar while you chat. Expand a folder to load it. Select a file and choose **Preview** to read it in the sidebar, or **Open in editor** to ask Orca to open a tab. The plugin never calls `workspace.open`.

## Use it in Home chat

Use Orca desktop 1.4.324 or later on macOS. From this folder, review the plugin first.

```sh
orca plugin inspect . --json
```

If you want to use the plugin, turn on plugins in **Settings → Plugins** and add this folder under **Development folders**. Alternatively, run `orca plugin dev load . --json` and review the approval command Orca returns. Only approve it if you trust the folder and its future edits. Orca reloads development folders on changes.

Open Home chat, then select **Project files** (folder icon) in the right sidebar. If needed, use `orca plugin open local.project-files --panel project-files --json` after loading.

1. Choose **Bot → Add bot…**, enter the bot’s exact display name and pick its local **Project**.
2. Select **Save bot**. Repeat for your other bots. The panel remembers names and project IDs in Orca’s plugin state. Changing the project while a saved bot is selected updates that mapping. **Forget bot** removes it.
3. Pick **Branch / worktree** to browse another checkout. The default is a checked-out `main`, then the project root, then the only available worktree. If several remain, choose one.
4. Filter by path in loaded folders. **Refresh** reloads the catalog and tree, keeping the current checkout when available. It clears previews, expansion and the filter.

## What follows automatically

**Follow workspace** uses the focused workspace ID when it matches one local workspace. Otherwise the panel can match the focused display name to a saved bot name. A display name is only a hint. Use distinct names. Workspace changes reset the selection. **Manual project** lets you browse without saving a bot.

Orca 1.4.324 exposes no active-bot event or bot-to-project binding in the plugin API. The public bot list also lacks the project ID. If two chats share the same workspace context, switching chats can leave the previous tree visible. Choose the bot manually in that case. The plugin cannot force Orca to show a sidebar in a view that hides it.

## Access and limits

- **trusted-worker** runs Node.js with your account’s access. Orca’s grants do not sandbox its file access.
- **workspace:read** gives access to project and workspace metadata, including terminal metadata and change events. The plugin uses project and workspace lists and focus events. It does not read chat history or run the CLI.
- **workspace:write** includes workspace changes, terminal focus and built-in commands. The plugin uses only `editor.open` on an explicit button press. Orca controls where that tab appears.
- Only uniquely identified local workspaces with a matching local project and canonical absolute paths are eligible. Remote and unknown hosts, symlinks, hard-linked files and common credential paths are blocked. The worker rechecks membership and path components on every request. Use trusted checkouts. A concurrent filesystem change can still race Orca opening a file.
- The tree shows up to 300 entries per folder, directories first. Preview accepts selected UTF-8 source and text formats up to 16 KiB. It screens names and content for common secrets. Screening can miss sensitive data or hide harmless files. Preview only files you trust.
- No network calls, terminal commands, file edits or background indexing.

## Development

Source repository [lewinskimaciej/orca-project-files-plugin](https://github.com/lewinskimaciej/orca-project-files-plugin). Orca derives the publisher from the repository owner for Git installs (`lewinskimaciej.project-files`) and uses `local.project-files` for folders.

No runtime packages or build step. Run from the repository root with TypeScript and `@types/node` available locally for type checking. Keep development dependencies out of the folder you load.

```sh
orca plugin types . --json
tsc -p .
orca plugin validate . --json
orca plugin test . --json
orca plugin check . --json
orca plugin inspect . --json
```

Tests use synthetic bots and disposable files. Check scenarios use the bundled sample folder. With Orca hidden or minimized, run `orca plugin shot . --scenario project --json` or replace `project` with `manual`.
