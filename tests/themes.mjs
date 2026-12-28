// Run from the repository root with Node 22.13+ and Ardia. Only a temporary blank tab is used.
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import assert from 'node:assert/strict'

const source = ['style', 'panel']
  .map((name) =>
    stripTypeScriptTypes(readFileSync('src/' + name + '.ts', 'utf8'))
      .replace("import { markup } from './style'", '')
      .replace('export const markup', 'const markup'),
  )
  .join('\n')

async function exercise(source) {
  return withTab('about:blank', async (p) => {
    await p.cdp('Emulation.setDeviceMetricsOverride', {
      width: 346,
      height: 500,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await p.evaluate((source) => {
      const listeners = {}
      const font = {
        cssFontFamily: 'monospace',
        fontSize: 13,
        lineHeight: 20,
        fontWeight: '400',
        fontLigatures: false,
        wordWrap: 'on',
      }
      const root = [
        'assets',
        'docs',
        'src',
        'tests',
        'index.ts',
        'package.json',
        'README.md',
        'tsconfig.json',
        ...Array.from({ length: 18 }, (_, i) => 'view-' + i + '.ts'),
      ].map((name, i) => ({ name, dir: i < 4 }))
      const docs = [{ name: 'guide.md', dir: false }]
      const workspace = { workspaceId: 'folder:sample', displayName: 'Writer', branch: '' }
      const view = {
        bot: 'Writer',
        key: 'main',
        options: [{ label: 'Notebook · main', key: 'main' }],
        target: { folder: workspace.workspaceId, id: 'm', branch: 'main', project: 'p', path: '' },
      }
      window.fixture = { font, listeners, reads: 0 }
      window.orca = {
        on: (key, handler) => (listeners[key] = handler),
        host: {
          has: () => true,
          call: async (k) => (k === 'editor.readTypography' ? font : workspace),
        },
        plugin: {
          request: async (k, input) => {
            if (k === 'files.view') {
              window.fixture.reads++
              if (window.fixture.fail) throw Error('fixture')
              return {
                ...view,
                dirs: [['', root], ...(input.paths.includes('docs') ? [['docs', docs]] : [])],
              }
            }
            if (k === 'files.list') return { entries: docs }
            if (k === 'files.preview')
              return { text: '# Project notes\n\nCheck the release notes before Friday.' }
            throw Error('Unexpected method')
          },
        },
      }
      new Function(source)()
    }, source)
    await p.click('[data-path="docs"]')
    await p.click('[data-path="docs/guide.md"]')
    await p.evaluate(() => {
      window.fixture.fontBefore = getComputedStyle(document.querySelector('pre')).fontSize
    })
    const result = []
    for (const mode of ['light', 'dark', 'custom']) {
      await p.click('#search')
      await p.fill('#filter', '.')
      await p.evaluate(() => {
        const f = window.fixture
        f.row = document.querySelector('[aria-selected=true]')
        f.listeners['editor.typography.changed']({
          ...f.font,
          fontSize: 14,
          lineHeight: 21,
          fontWeight: '500',
          fontLigatures: true,
          wordWrap: 'off',
        })
        document.querySelector('#tree').scrollTop = 26
      })
      await p.hover('#refresh')
      const report = await p.evaluate(async (mode) => {
        const f = window.fixture
        const get = (s) => document.querySelector(s)
        const css = (s, pseudo) => getComputedStyle(get(s), pseudo)
        const root = document.documentElement
        const light = mode === 'light',
          custom = mode === 'custom'
        const scheme = light ? 'light' : 'dark'
        const tokens = light
          ? [
              '#fafafa',
              '#18181b',
              '#52525b',
              '#dbeafe',
              '#14284a',
              '#fff',
              '#27272a',
              '#fff',
              '#18181b',
              '#1d4ed8',
              '#b91c1c',
              '#d4d4d8',
            ]
          : custom
            ? [
                '#201335',
                '#fff3cb',
                '#cfbbea',
                '#ffca55',
                '#241331',
                '#31204d',
                '#a7ffde',
                '#402854',
                '#fff1b9',
                '#53f5bb',
                '#ff7a91',
                '#805b94',
              ]
            : [
                '#0c1016',
                '#e6edf3',
                '#9aaac0',
                '#27364c',
                '#fff',
                '#141d2a',
                '#d7e5f6',
                '#1b2432',
                '#edf4ff',
                '#82baff',
                '#ff8181',
                '#354457',
              ]
        const keys =
          'background foreground muted-foreground accent accent-foreground card card-foreground popover popover-foreground ring destructive border'.split(
            ' ',
          )
        const apply = () => {
          root.className = scheme
          keys.forEach((key, i) => root.style.setProperty('--orca-' + key, tokens[i]))
          for (const [key, value] of Object.entries({
            primary: tokens[9],
            'primary-foreground': tokens[0],
            input: tokens[11],
            radius: custom ? '2px' : '6px',
            'font-sans': 'system-ui',
            'font-mono': 'monospace',
          }))
            root.style.setProperty('--orca-' + key, value)
          f.listeners.theme?.({ colorScheme: scheme })
        }
        const before = f.reads
        apply()
        const noReload = f.reads === before
        const selected = '[aria-selected=true]'
        const selection = () => [css(selected).color, css(selected, '::before').backgroundColor]
        const open = selection()
        // Reapply the same scheme with different tokens while the retained frame is hidden.
        document.body.style.visibility = 'hidden'
        root.style.setProperty('--orca-accent', tokens[5])
        const hidden = selection()
        apply()
        document.body.style.visibility = 'visible'
        window.dispatchEvent(new Event('focus'))
        await Promise.resolve()
        get('#settings').click()
        const lum = (rgb) =>
          rgb
            .match(/[\d.]+/g)
            .slice(0, 3)
            .map((n) => n / 255)
            .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
            .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0)
        const ratio = (a, b) => {
          const x = lum(a),
            y = lum(b)
          return +((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)).toFixed(2)
        }
        const bg = css('body').backgroundColor
        const ratios = {
          tree: ratio(css('.row[aria-selected=false]').color, bg),
          hover: ratio(css('#refresh').color, css('#refresh').backgroundColor),
          focus: ratio(css('#filter').outlineColor, bg),
          selection: ratio(...selection()),
          preview: ratio(css('pre').color, css('#preview').backgroundColor),
          settings: ratio(css('#preferences').color, css('#preferences').backgroundColor),
          toolbar: ratio(css('#collapse').color, bg),
          placeholder: ratio(css('#filter', '::placeholder').color, bg),
        }
        const popover = get('#preferences').matches(':popover-open')
        get('#settings').click()
        return {
          mode,
          ratios,
          noReload,
          selection: selection(),
          popover,
          stable:
            hidden[1] !== open[1] &&
            JSON.stringify(open) === JSON.stringify(selection()) &&
            f.row === get(selected) &&
            get('#filter').value === '.' &&
            get('#tree').scrollTop === 26,
          metrics: [
            css('.row').height,
            css(selected).paddingLeft,
            css('.row svg').width,
            css('.row').gap,
          ],
          font: [f.fontBefore, css('pre').fontSize, css('pre').lineHeight, css('pre').whiteSpace],
        }
      }, mode)
      await p.evaluate(() => {
        document.querySelector('#tree').scrollTop = 0
        document.getElementById('search').click()
        window.fixture.listeners['editor.typography.changed']({
          ...window.fixture.font,
          fontSize: 14,
          lineHeight: 21,
        })
      })
      if (mode === 'custom') await p.click('#settings')
      report.png = (
        await p.cdp('Page.captureScreenshot', {
          format: 'png',
          clip: { x: 0, y: 0, width: 346, height: 500, scale: 1 },
        })
      ).data
      if (mode === 'custom') await p.click('#settings')
      result.push(report)
    }
    const error = await p.evaluate(async () => {
      window.fixture.fail = true
      await document.getElementById('refresh').onclick()
      const note = document.querySelector('#note')
      return (
        note.dataset.state === 'error' &&
        getComputedStyle(note).borderInlineStartColor === 'rgb(255, 122, 145)'
      )
    })
    return { result, error }
  })
}
const out = '.orca/shots'
mkdirSync(out, { recursive: true })
const report = out + '/themes.json'
execFileSync(
  'ardia',
  [
    'browse',
    'script',
    '--close',
    '--out',
    report,
    '-e',
    'return await (' + exercise.toString() + ')(' + JSON.stringify(source) + ')',
  ],
  { stdio: ['ignore', 'ignore', 'inherit'] },
)
const { result, error } = JSON.parse(readFileSync(report, 'utf8'))
assert(error)
for (const row of result) {
  console.log(row.mode, row.ratios)
  assert(row.stable && row.noReload && row.popover)
  assert.deepEqual(row.metrics, ['26px', '16px', '12px', '4px'])
  assert.deepEqual(row.font, ['13px', '14px', '21px', 'pre'])
  assert(row.ratios.focus >= 3)
  assert(
    Math.min(
      ...Object.entries(row.ratios)
        .filter(([k]) => k !== 'focus')
        .map(([, v]) => v),
    ) >= 4.5,
  )
  writeFileSync(out + '/theme-' + row.mode + '.png', Buffer.from(row.png, 'base64'))
}
assert.equal(new Set(result.map((r) => r.selection.join())).size, 3)
