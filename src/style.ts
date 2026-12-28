const paths = {
  arrow: 'M9 6l6 6-6 6',
  spacer: '',
  folder: 'M3 19V5h7l2 3h9v11Z',
  folderOpen: 'M3 19V5h7l2 3h8v3M3 19l3-8h16l-3 8Z',
  file: 'M6 3h8l5 5v13H6ZM14 3v6h5M9 13h7m-7 4h6',
  search: 'M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 5 6',
  refresh: 'M3 11a9 9 0 0 1 15-6l3 3m0-5v5h-5M21 13a9 9 0 0 1-15 6l-3-3m0 5v-5h5',
  settings:
    'M10 2h4l.7 2.5 2 .9 2.4-1.1 2.1 3.6-2 1.8v4.6l2 1.8-2.1 3.6-2.4-1.1-2 .9L14 22h-4l-.7-2.5-2-.9-2.4 1.1-2.1-3.6 2-1.8V9.7l-2-1.8 2.1-3.6 2.4 1.1 2-.9ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
  collapse: 'M5 8h13v13H5ZM9 4h13v13M8 14h7',
  close: 'M6 6l12 12M6 18 18 6',
  open: 'M14 4h6v6M20 4 10 14M10 5H4v15h15v-6',
}
function svg(key: keyof typeof paths) {
  return `<svg class="${key}" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[key]}"/></svg>`
}
function button(id: keyof typeof paths, label: string) {
  return `<button id="${id}" title="${label}" aria-label="${label}">${svg(id)}</button>`
}
export const markup = `
<style>
/* Orca updates these variables in place, including for custom themes of the same mode.
   Frame APIs expose colors and radius, but not the Files pane's layout metrics. */
:root {
  --corner: min(var(--orca-radius, 4px), 4px);
  --gap: 4px;
  --indent: 8px;
  --action: 24px;
  --inset: 6px;
  color-scheme: light;
  accent-color: var(--orca-primary);
}
:root.dark { color-scheme: dark }
* {
  box-sizing: border-box;
  scrollbar-color: color-mix(in srgb, var(--orca-muted-foreground) 60%, transparent) transparent;
  scrollbar-width: thin;
}
::selection { color: var(--orca-primary-foreground); background: var(--orca-primary) }
[hidden], #note:empty { display: none !important }
body {
  margin: 0;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--orca-background);
  color: var(--orca-foreground);
  font: 12px/16px var(--orca-font-sans, system-ui);
}
button, input, select {
  font: inherit;
  color: inherit;
  background: transparent;
  border: 0;
  border-radius: var(--corner);
  min-width: 0;
}
button, select { cursor: pointer; height: var(--action); padding: var(--gap) }
button {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: var(--action);
  color: var(--orca-muted-foreground);
}
button:not(.row):is(:hover, [aria-pressed=true]), select:hover,
header:has(+ #preferences:popover-open) #settings,
#preferences label:has(:enabled):hover {
  background: var(--orca-accent);
  color: var(--orca-accent-foreground);
}
:focus-visible { outline: 2px solid var(--orca-ring); outline-offset: -2px }
svg {
  width: 14px;
  height: 14px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
header, footer {
  display: flex;
  align-items: center;
  padding: var(--gap) var(--inset);
  gap: 2px;
  flex: none;
}
#bot { font-weight: 500; max-width: 31%; padding-left: 2px }
span, select { white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
#path { flex: 1 }
#worktrees { field-sizing: content; flex: 0 1 auto; max-width: 100% }
.actions { display: flex; flex: none; gap: 2px; margin-left: auto }
@media (max-width: 280px) {
  #bot { max-width: 24% }
  .actions { gap: 0 }
  #collapse { display: none }
}
#preferences, option {
  background: var(--orca-popover);
  color: var(--orca-popover-foreground);
}
#preferences {
  position: fixed;
  inset: calc(var(--action) + var(--inset)) var(--inset) auto auto;
  margin: 0;
  padding: var(--gap);
  border: 1px solid var(--orca-border);
  border-radius: var(--orca-radius);
  box-shadow: 0 4px 14px color-mix(in srgb, var(--orca-foreground) 12%, transparent);
}
#preferences label {
  display: flex;
  gap: var(--inset);
  align-items: center;
  padding: var(--inset);
  border-radius: var(--corner);
}
#preferences input { margin: 0; outline-offset: 1px }
#preferences label:has(:disabled) { color: var(--orca-muted-foreground) }
#filter {
  padding: var(--gap) var(--inset);
  margin: 0 var(--inset) var(--gap);
  border: 1px solid var(--orca-input);
  caret-color: var(--orca-foreground);
}
#filter::placeholder { color: var(--orca-muted-foreground); opacity: 1 }
#note, #tree:not(:has(button)) { padding: 5px 10px; color: var(--orca-muted-foreground) }
#tree { flex: 1; overflow: auto; padding: var(--gap) 0 var(--indent) }
.row {
  height: 26px;
  width: 100%;
  position: relative;
  isolation: isolate;
  justify-content: flex-start;
  gap: var(--gap);
  color: inherit;
  padding: var(--gap) 12px var(--gap) calc((1 + var(--depth)) * var(--indent));
}
.row svg { width: 12px; height: 12px; color: var(--orca-muted-foreground) }
.row[aria-expanded=true] .arrow { transform: rotate(90deg) }
.row:is(:hover, [aria-selected=true]) { color: var(--orca-accent-foreground) }
.row:is(:hover, [aria-selected=true]) svg { color: inherit }
.row::before {
  content: '';
  position: absolute;
  inset: 0 var(--inset);
  border-radius: var(--corner);
  z-index: -1;
}
.row:is(:hover, [aria-selected=true])::before { background: var(--orca-accent) }
.row:focus-visible { outline: none }
.row:focus-visible::before { outline: 1px solid var(--orca-ring); outline-offset: -1px }
#preview {
  max-height: 46%;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--orca-border);
  background: var(--orca-card);
  color: var(--orca-card-foreground);
}
footer button { color: inherit }
pre {
  overflow-wrap: anywhere;
  overflow: auto;
  margin: 0;
  padding: var(--gap) 10px 12px;
  font-family: var(--editor-family, var(--orca-font-mono, monospace));
  font-size: var(--editor-size, 1em);
  font-weight: var(--editor-weight, inherit);
  line-height: var(--editor-height, 1.5);
  font-variant-ligatures: var(--editor-ligatures, normal);
  white-space: var(--editor-wrap, pre-wrap);
}
#text[data-state] { font: inherit; white-space: normal }
#note[data-state=error], #text[data-state=error] {
  margin: var(--gap) var(--inset);
  padding: var(--inset);
  color: var(--orca-foreground);
  background: var(--orca-background);
  border-inline-start: 3px solid var(--orca-destructive);
}
</style>
<template id="icons">${(['arrow', 'spacer', 'file', 'folder', 'folderOpen'] as const).map(svg).join('')}</template>
<header><span id="bot"></span><select id="worktrees" aria-label="Worktree"></select><div class="actions" role="group" aria-label="File actions">${button('search', 'Filter loaded files')}${button('collapse', 'Collapse folders')}${button('settings', 'Settings')}${button('refresh', 'Refresh')}</div></header>
<div id="preferences" popover><label><input id="auto" type="checkbox" checked>Follow active worktree</label><label><input id="hidden" type="checkbox" checked>Show hidden files</label></div>
<input hidden id="filter" type="search" aria-label="Filter loaded files" placeholder="Filter loaded files">
<div id="note" role="status"></div>
<div id="tree" role="tree" aria-label="Project files"></div>
<section id="preview" hidden><footer><span id="path"></span>${button('open', 'Open in editor')}${button('close', 'Close preview')}</footer><pre id="text"></pre></section>`
