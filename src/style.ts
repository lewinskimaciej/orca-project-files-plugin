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
  return (
    '<svg class="' +
    key +
    '" viewBox="0 0 24 24" aria-hidden="true"><path d="' +
    paths[key] +
    '"/></svg>'
  )
}
function button(id: keyof typeof paths, label: string) {
  return (
    '<button id="' +
    id +
    '" title="' +
    label +
    '" aria-label="' +
    label +
    '">' +
    svg(id) +
    '</button>'
  )
}
export const markup = `
<style>
*{box-sizing:border-box;scrollbar-color:color-mix(in srgb,var(--orca-muted-foreground) 45%,transparent) transparent;scrollbar-width:thin}
html.dark{color-scheme:dark}
[hidden],#note:empty{display:none!important}
body{margin:0;height:100vh;display:flex;flex-direction:column;background:var(--orca-background);color:var(--orca-foreground);font:12px/16px var(--orca-font-sans,system-ui);overflow:hidden}
button,input,select{font:inherit;color:inherit;background:transparent;border:0;border-radius:4px;min-width:0}
button,select{cursor:pointer;height:24px;padding:4px}
button{display:flex;align-items:center;justify-content:center;flex:none;color:var(--orca-muted-foreground)}
button:hover,select:hover{background:var(--orca-accent);color:var(--orca-foreground)}
:focus-visible{outline:1px solid var(--orca-ring);outline-offset:-1px}
svg{width:14px;height:14px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
header,footer{display:flex;align-items:center;padding:4px 6px;gap:2px;flex:none}
#bot{font-weight:500;max-width:31%;padding-left:2px}
span,select{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#path{flex:1}
#worktrees{field-sizing:content;flex:0 1 auto;max-width:100%;text-overflow:ellipsis}
.actions{display:flex;flex:none;gap:2px;margin-left:auto}
.actions button{width:24px;height:24px}
#preferences{position:fixed;inset:30px 6px auto auto;margin:0;padding:5px;border:1px solid var(--orca-border);border-radius:6px;background:var(--orca-popover,var(--orca-background));color:var(--orca-popover-foreground,var(--orca-foreground));box-shadow:0 4px 14px #0002}
#preferences label{display:flex;gap:6px;align-items:center;padding:5px;border-radius:4px}
#preferences label:hover{background:var(--orca-accent)}
#preferences input{padding:0;margin:0;accent-color:var(--orca-primary)}
@media(max-width:280px){#bot{max-width:24%}.actions{gap:0}#collapse{display:none}}
option{background:var(--orca-popover);color:var(--orca-popover-foreground)}
input{padding:4px 6px;margin:0 6px 4px;border:1px solid var(--orca-input)}
#note,#tree:not(:has(button)){padding:5px 10px;color:var(--orca-muted-foreground)}
#tree{flex:1;overflow:auto;padding:4px 0 8px}
.row{height:26px;width:100%;position:relative;isolation:isolate;justify-content:flex-start;gap:4px;color:inherit;padding:4px 12px 4px 8px}
.row svg{width:12px;height:12px;color:var(--orca-muted-foreground)}
.row[aria-expanded=true] .arrow{transform:rotate(90deg)}
.row:hover{background:none}
.row:hover:before,.row[aria-selected=true]:before{content:'';position:absolute;inset:0 6px;background:var(--orca-accent);border-radius:4px;z-index:-1}
.row[aria-selected=true]{color:var(--orca-accent-foreground)}
#preview{max-height:46%;display:flex;flex-direction:column;border-top:1px solid var(--orca-border)}
pre{white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;margin:0;padding:4px 10px 12px;font:12px/18px var(--orca-font-mono,monospace)}
</style>
<template id="icons">${(['arrow', 'spacer', 'file', 'folder', 'folderOpen'] as const).map(svg).join('')}</template>
<header><span id="bot"></span><select id="worktrees" aria-label="Worktree"></select><div class="actions" role="group" aria-label="File actions">${button('search', 'Filter loaded files')}${button('collapse', 'Collapse folders')}${button('settings', 'Settings')}${button('refresh', 'Refresh')}</div></header>
<div id="preferences" popover><label><input id="auto" type="checkbox" checked>Follow active worktree</label><label><input id="hidden" type="checkbox" checked>Show hidden files</label></div>
<input hidden id="filter" type="search" aria-label="Filter loaded files" placeholder="Filter loaded files">
<div id="note" role="status"></div>
<div id="tree" role="tree" aria-label="Project files"></div>
<section id="preview" hidden><footer><span id="path"></span>${button('open', 'Open in editor')}${button('close', 'Close preview')}</footer><pre id="text"></pre></section>`
