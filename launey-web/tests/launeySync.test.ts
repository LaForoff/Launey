import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Connect, ViteDevServer } from 'vite'
import type { Space, UrlTile } from '../src/types/space.ts'
import type { AppSettings } from '../src/lib/settingsApi.ts'
import { fromLauneyExportSpaces, toLauneyExportSpaces } from '../src/lib/launeySync.ts'
import { exportLauneyData, importLauneyData } from '../src/lib/syncApi.ts'

const settings: AppSettings = {
  appearanceTheme: 'system',
  searchEngine: 'google',
  backgroundBlur: 0,
  backgroundDim: 0,
  dynamicBackground: true,
  checkUpdatesOnOpen: false,
  weatherLocation: '',
  timeZone: 'system',
  language: 'en',
  background: { type: 'default' },
  syncMeta: {
    lastExportAt: null,
    lastImportAt: null,
    iCloudEnabled: false,
    lastICloudSyncAt: null,
  },
}

const shortcut: UrlTile = {
  kind: 'url',
  id: 'editor',
  title: 'Editor',
  href: 'https://editor.example',
  icon: 'E',
  addFrame: false,
  accent: '#aabbcc',
  appStoreBundleId: 'org.example.editor',
  restoreOrigin: { spaceId: 'home', tileIndex: 1 },
  iconCustomization: {
    version: 3,
    scale: 75,
    hasBackground: true,
    backgroundColor: '#123456',
    volumeAlpha: 30,
    volumePlacement: 'below',
    edgeAlpha: 25,
    edgeThickness: 1.5,
  },
}

const spaces: Space[] = [
  {
    id: 'home',
    title: 'Home',
    background: { type: 'default' },
    tiles: [
      shortcut,
      {
        kind: 'folder',
        id: 'work',
        title: 'Work',
        icon: '',
        accent: 'rgba(255, 255, 255, 0.24)',
        items: [
          { ...shortcut, id: 'nested', appStoreBundleId: 'org.example.nested', accent: '#654321' },
        ],
      },
    ],
  },
]

test('v1 export and import preserve URL and folder metadata through the actual dev handlers', async (t) => {
  // The real import writes settings. Load the plugin only after isolating its cwd and HOME;
  // exercise the normal browser API client in-process, without a listener or external requests.
  const sandbox = mkdtempSync(join(tmpdir(), 'launey-sync-test-'))
  const cwd = process.cwd()
  const home = process.env.HOME
  t.after(() => {
    process.chdir(cwd)
    if (home === undefined) {
      delete process.env.HOME
    } else {
      process.env.HOME = home
    }
    rmSync(sandbox, { recursive: true, force: true })
  })
  process.env.HOME = sandbox
  process.chdir(sandbox)
  const { iconApiPlugin } = await import('../vite.plugins/iconApi.ts')
  const plugin = iconApiPlugin()
  let route: Connect.NextHandleFunction
  const server = {
    middlewares: {
      use(handler: Connect.NextHandleFunction) {
        route = handler
      },
    },
  }
  assert.equal(typeof plugin.configureServer, 'function')
  if (typeof plugin.configureServer !== 'function') {
    throw Error('missing dev middleware')
  }
  plugin.configureServer.call(null!, server as unknown as ViteDevServer)

  t.mock.method(
    globalThis,
    'fetch',
    (path: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      assert.ok(path === '/api/export' || path === '/api/import')
      const req = Object.assign(Readable.from([init.body]), {
        method: init.method,
        url: path,
        headers: init.headers,
      })
      const res = {
        statusCode: 0,
        setHeader() {},
        end(body: string) {
          resolve(new Response(body, { status: this.statusCode }))
        },
      }
      route(
        req as unknown as IncomingMessage,
        res as unknown as ServerResponse,
        () => reject(Error('unhandled route')),
      )
    }),
  )

  const { file } = await exportLauneyData({
    spaces: toLauneyExportSpaces(spaces),
    activeSpaceId: 'home',
    settings,
  })
  assert.equal(file.version, 1)
  const imported = await importLauneyData(file)
  assert.equal(imported.ok, true)
  assert.equal(imported.activeSpaceId, 'home')
  assert.deepEqual(fromLauneyExportSpaces(imported.spaces), spaces)

  // Existing v1 backups did not write the fields. Ignore wrong types as well.
  for (const item of file.spaces[0].items) {
    delete item.accent
    if (item.type === 'url') {
      delete item.appStoreBundleId
    } else {
      Object.assign(item.items[0], { accent: 123, appStoreBundleId: false })
    }
  }
  const [tile, folder] = fromLauneyExportSpaces((await importLauneyData(file)).spaces)[0].tiles
  assert.equal(tile.accent, '#8fb8ff')
  if (tile.kind !== 'url' || folder.kind !== 'folder') {
    throw Error('unexpected tile shape')
  }
  assert.equal(tile.appStoreBundleId, undefined)
  assert.equal(folder.accent, '#8fb8ff')
  assert.equal(folder.items[0].accent, '#8fb8ff')
  assert.equal(folder.items[0].appStoreBundleId, undefined)
})
