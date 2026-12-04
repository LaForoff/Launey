import { createAnyLogoService } from './anyLogoApi'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, extname, resolve } from 'node:path'
import type { Connect, Plugin } from 'vite'
import type { IconCustomization, SpaceBackground } from '../src/types/space'

// The desktop app can attach to Vite during development. Both runtimes must
// use exactly the same persistent cache; project/public is only a build asset
// directory and is not the user's icon library.
const LAUNEY_APPLICATION_SUPPORT_DIR = resolve(homedir(), 'Library/Application Support/Launey')
const ICONS_PUBLIC_DIR = resolve(LAUNEY_APPLICATION_SUPPORT_DIR, 'user-icons')
const ICON_CACHE_PUBLIC_DIR = resolve(LAUNEY_APPLICATION_SUPPORT_DIR, 'icon-cache')
const BACKGROUNDS_PUBLIC_DIR = resolve(LAUNEY_APPLICATION_SUPPORT_DIR, 'user-backgrounds')
const ARC_IMPORT_FILE = resolve(process.cwd(), 'import/launey-spaces-from-arc.json')
const SETTINGS_DATA_DIR = resolve(process.cwd(), 'data')
const SETTINGS_FILE = resolve(SETTINGS_DATA_DIR, 'settings.json')
const ICLOUD_DRIVE_SYNC_FILE = resolve(SETTINGS_DATA_DIR, 'workspace.launeysync')
const ICON_PATH_PREFIX = '/user-icons/'
const ICON_CACHE_PATH_PREFIX = '/icon-cache/'
const BACKGROUND_PATH_PREFIX = '/user-backgrounds/'
const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ico',
  '.bmp',
  '.avif',
])
const ALLOWED_BACKGROUND_EXTENSIONS = new Set([
  ...ALLOWED_EXTENSIONS,
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
])
const APP_STORE_COUNTRIES = ['us', 'ru', 'gb', 'tr', 'de', 'fr', 'pl', 'kz'] as const
const MIN_RELEVANCE_SCORE = 40
const DEFAULT_APP_SETTINGS = {
  appearanceTheme: 'system',
  searchEngine: 'google',
  backgroundBlur: 0,
  backgroundDim: 0,
  dynamicBackground: true,
  checkUpdatesOnOpen: true,
  weatherLocation: 'Москва, Россия',
  timeZone: 'system',
  language: 'ru',
  background: { type: 'default' },
} as const

const LAUNEY_EXPORT_VERSION = 1 as const

type ExportUrlItem = {
  type: 'url'
  id: string
  title: string
  url: string
  icon: string
  addFrame: boolean
  iconCustomization?: IconCustomization
  restoreOrigin?: {
    spaceId: string
    tileIndex: number
  }
}

type ExportFolderItem = {
  type: 'folder'
  id: string
  title: string
  icon?: string
  items: ExportUrlItem[]
}

type ExportSpace = {
  id: string
  title: string
  background?: SpaceBackground
  items: Array<ExportUrlItem | ExportFolderItem>
}

type LauneyExportPayload = {
  version: number
  app: string
  exportedAt: string
  settings: AppSettingsPayload
  spaces: ExportSpace[]
  activeSpaceId: string
  assets: {
    icons: Record<string, { mimeType: string; data: string }>
    backgrounds?: Record<string, { mimeType: string; data: string }>
  }
  warnings?: string[]
}

export function iconApiPlugin(): Plugin {
  const anyLogo = createAnyLogoService({ imageDir: ICON_CACHE_PUBLIC_DIR })
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    if (anyLogo.handleAsset(req, res)) return
    const brandPath = req.url?.split('?')[0]
    if (brandPath === '/api/brand-search' || brandPath === '/api/brand-kit' || brandPath === '/api/brand-image') {
      void anyLogo.handle(req, res)
      return
    }
    if (req.method === 'GET' && servePersistentAsset(req, res)) {
      return
    }

    if (
      !req.url?.startsWith('/api/icons') &&
      req.url !== '/api/backgrounds' &&
      req.url !== '/api/cache-icon' &&
      req.url !== '/api/arc-import-spaces' &&
      !req.url?.startsWith('/api/app-store-icon') &&
      !req.url?.startsWith('/api/site-icons') &&
      !req.url?.startsWith('/api/search-suggestions') &&
      !req.url?.startsWith('/api/settings') &&
      !req.url?.startsWith('/api/icloud-drive/') &&
      req.url !== '/api/export' &&
      req.url !== '/api/import' &&
      req.url !== '/api/updates/check' &&
      req.url !== '/api/updates/status'
    ) {
      next()
      return
    }

    void handleIconRequest(req, res, next)
  }

  return {
    name: 'icon-api',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}

async function handleIconRequest(
  req: IncomingMessage,
  res: ServerResponse,
  next: Connect.NextFunction,
) {
  try {
    if (req.method === 'POST' && req.url === '/api/icons') {
      const buffer = await readRequestBody(req)
      const fileNameHeader = getHeaderValue(req.headers['x-file-name'])
      const contentType = getHeaderValue(req.headers['content-type'])

      if (buffer.length === 0) {
        sendJson(res, 400, { error: 'Empty file' })
        return
      }

      const iconPath = saveIconFile(buffer, fileNameHeader, contentType)
      sendJson(res, 200, { path: iconPath })
      return
    }

    if (req.method === 'POST' && req.url === '/api/backgrounds') {
      const buffer = await readRequestBody(req)
      const fileNameHeader = getHeaderValue(req.headers['x-file-name'])
      const contentType = getHeaderValue(req.headers['content-type'])

      if (buffer.length === 0) {
        sendJson(res, 400, { error: 'Empty file' })
        return
      }

      const backgroundPath = saveBackgroundFile(buffer, fileNameHeader, contentType)
      sendJson(res, 200, { path: backgroundPath })
      return
    }

    if (req.method === 'POST' && req.url === '/api/cache-icon') {
      const rawBody = (await readRequestBody(req)).toString('utf8')
      const parsedBody = rawBody ? parseCacheIconRequest(rawBody) : {}
      const remoteUrl = parsedBody.iconUrl?.trim()

      if (!remoteUrl) {
        sendJson(res, 400, { error: 'Invalid icon url' })
        return
      }

      const localIcon = await cacheRemoteIconFile(remoteUrl)
      sendJson(res, 200, { ok: true, localIcon })
      return
    }

    if (req.method === 'POST' && req.url === '/api/icons/cache-remote') {
      const rawBody = (await readRequestBody(req)).toString('utf8')
      const parsedBody = rawBody ? parseRemoteIconRequest(rawBody) : {}
      const remoteUrl = parsedBody.url?.trim()

      if (!remoteUrl) {
        sendJson(res, 400, { error: 'Invalid icon url' })
        return
      }

      const localIcon = await cacheRemoteIconFile(remoteUrl)
      sendJson(res, 200, { path: localIcon })
      return
    }

    if (req.method === 'DELETE' && req.url === '/api/icons') {
      const rawBody = (await readRequestBody(req)).toString('utf8')
      const parsedBody = rawBody ? parseDeleteRequest(rawBody) : {}

      if (!isSafeIconPath(parsedBody.path)) {
        sendJson(res, 400, { error: 'Invalid icon path' })
        return
      }

      unlinkSync(resolve(ICONS_PUBLIC_DIR, parsedBody.path.slice(ICON_PATH_PREFIX.length)))
      sendJson(res, 200, { ok: true })
      return
    }

    if (req.method === 'GET' && req.url === '/api/arc-import-spaces') {
      const rawJson = readFileSync(ARC_IMPORT_FILE, 'utf8')
      sendJson(res, 200, JSON.parse(rawJson))
      return
    }

    if (req.method === 'POST' && req.url === '/api/updates/check') {
      // The Vite dev server cannot call Sparkle. Tell the browser explicitly so
      // it can dispatch the request to the running macOS app via its URL scheme.
      sendJson(res, 200, { ok: true, native: false })
      return
    }

    if (req.method === 'GET' && req.url === '/api/updates/status') {
      sendJson(res, 200, { checking: false })
      return
    }

    if (req.method === 'GET' && req.url === '/api/settings') {
      const settings = ensureSettingsFile()
      console.log('[settings] loaded from file')
      sendJson(res, 200, settings)
      return
    }

    if (req.method === 'GET' && req.url === '/api/icloud-drive/status') {
      sendJson(res, 200, makeDevICloudDriveStatus())
      return
    }

    if (req.method === 'POST' && req.url === '/api/icloud-drive/select') {
      sendJson(res, 200, { ...makeDevICloudDriveStatus(), enabled: true, message: 'Dev-папка подключена' })
      return
    }

    if (req.method === 'POST' && req.url === '/api/icloud-drive/push') {
      const rawBody = (await readRequestBody(req)).toString('utf8')
      const parsedBody = rawBody ? parseExportRequest(rawBody) : null
      if (!parsedBody) {
        sendJson(res, 400, { error: 'Invalid sync payload' })
        return
      }
      const file = await buildLauneyExport(parsedBody)
      if (file.warnings?.some((warning) => warning.startsWith('Файл фона не найден:') || warning.startsWith('Не удалось прочитать фон:'))) {
        sendJson(res, 422, { error: 'Не удалось сохранить обои в iCloud' })
        return
      }
      mkdirSync(dirname(ICLOUD_DRIVE_SYNC_FILE), { recursive: true })
      writeFileSync(ICLOUD_DRIVE_SYNC_FILE, `${JSON.stringify(file)}\n`)
      sendJson(res, 200, makeDevICloudDriveStatus())
      return
    }

    if (req.method === 'GET' && req.url === '/api/icloud-drive/pull') {
      if (!existsSync(ICLOUD_DRIVE_SYNC_FILE)) {
        sendJson(res, 404, { error: 'No iCloud Drive workspace' })
        return
      }
      sendJson(res, 200, {
        file: JSON.parse(readFileSync(ICLOUD_DRIVE_SYNC_FILE, 'utf8')),
        updatedAt: statSync(ICLOUD_DRIVE_SYNC_FILE).mtime.toISOString(),
      })
      return
    }

    if (req.method === 'POST' && req.url === '/api/export') {
      const rawBody = (await readRequestBody(req)).toString('utf8')
      const parsedBody = rawBody ? parseExportRequest(rawBody) : null

      if (!parsedBody) {
        sendJson(res, 400, { error: 'Invalid export payload' })
        return
      }

      const payload = await buildLauneyExport(parsedBody)
      const fileName = `launey-export-${new Date().toISOString().slice(0, 10)}.launeyexport`
      sendFileJson(res, fileName, payload)
      return
    }

    if (req.method === 'POST' && req.url === '/api/import') {
      const rawBody = (await readRequestBody(req)).toString('utf8')
      const parsedBody = rawBody ? parseImportRequest(rawBody) : null

      if (!parsedBody) {
        sendJson(res, 400, { error: 'Invalid import payload' })
        return
      }

      const imported = await applyLauneyImport(parsedBody)
      sendJson(res, 200, imported)
      return
    }

    if (req.method === 'POST' && req.url === '/api/settings') {
      const rawBody = (await readRequestBody(req)).toString('utf8')
      const parsedBody = rawBody ? parseSettingsRequest(rawBody) : {}
      const settings = sanitizeSettingsPayload(parsedBody)
      writeSettingsFile(settings)
      console.log('[settings] saved to file')
      sendJson(res, 200, settings)
      return
    }

    if (req.method === 'GET' && req.url?.startsWith('/api/app-store-icon')) {
      const requestUrl = new URL(req.url, 'http://localhost')
      const query = requestUrl.searchParams.get('query')?.trim() ?? ''
      const countryParam = requestUrl.searchParams.get('country')?.trim().toLowerCase()
      const selectedCountry =
        countryParam && APP_STORE_COUNTRIES.includes(countryParam as (typeof APP_STORE_COUNTRIES)[number])
          ? countryParam
          : undefined

      if (query.length < 2) {
        sendJson(res, 200, { ok: false, error: 'Иконка не найдена' })
        return
      }

      const iconPayload = await findAppStoreIcon(query, selectedCountry)
      sendJson(res, 200, iconPayload)
      return
    }

    if (req.method === 'GET' && req.url?.startsWith('/api/site-icons')) {
      const requestUrl = new URL(req.url, 'http://localhost')
      const rawUrl = requestUrl.searchParams.get('url')?.trim() ?? ''
      const title = requestUrl.searchParams.get('title')?.trim() ?? ''
      const iconPayload = await findOfficialSiteIcons(rawUrl, title)
      sendJson(res, 200, iconPayload)
      return
    }


    if (req.method === 'GET' && req.url?.startsWith('/api/search-suggestions')) {
      const requestUrl = new URL(req.url, 'http://localhost')
      const query = requestUrl.searchParams.get('q')?.trim() ?? ''
      const engine = normalizeSearchEngine(requestUrl.searchParams.get('engine') ?? undefined)

      if (!query) {
        sendJson(res, 200, { suggestions: [] })
        return
      }

      sendJson(res, 200, { suggestions: await requestSearchSuggestions(engine, query) })
      return
    }

    next()
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unexpected error'
    const status =
      message === 'Invalid JSON body' ||
      message === 'Invalid icon path' ||
      message === 'Invalid settings payload'
        ? 400
        : 500

    sendJson(res, status, { error: message })
  }
}

function makeDevICloudDriveStatus() {
  const updatedAt = existsSync(ICLOUD_DRIVE_SYNC_FILE) ? statSync(ICLOUD_DRIVE_SYNC_FILE).mtime.toISOString() : null
  return { enabled: existsSync(ICLOUD_DRIVE_SYNC_FILE), message: 'Dev-папка iCloud Drive', updatedAt, folderPath: dirname(ICLOUD_DRIVE_SYNC_FILE) }
}

interface AppStoreSearchResult {
  trackName?: string
  trackViewUrl?: string
  bundleId?: string
  sellerName?: string
  artworkUrl512?: string
  artworkUrl100?: string
  artworkUrl60?: string
}

type AppSettingsPayload = {
  appearanceTheme: 'system' | 'light' | 'dark'
  searchEngine: 'google' | 'yandex' | 'duckduckgo' | 'bing'
  backgroundBlur: number
  backgroundDim: number
  dynamicBackground: boolean
  checkUpdatesOnOpen: boolean
  weatherLocation: string
  timeZone: string
  language: 'ru' | 'en'
  background:
    | { type: 'default' }
    | { type: 'image-url'; value: string }
    | { type: 'video-url'; value: string }
    | { type: 'local-image'; value: string; fileName?: string }
    | { type: 'local-video'; value: string; fileName?: string }
}

async function findAppStoreIcon(query: string, country?: string) {
  const countries = country ? [country] : [...APP_STORE_COUNTRIES]

  const settledPayloads = await Promise.allSettled(
    countries.map((countryCode) => findAppStoreIconsByCountry(query, countryCode)),
  )
  const results = settledPayloads.flatMap((result) =>
    result.status === 'fulfilled' && result.value.ok ? result.value.results : [],
  )
  const uniqueResults = deduplicateAppStoreResults(results)

  const first = uniqueResults[0]
  if (first) {
    return {
      ok: true as const,
      title: first.title,
      appUrl: first.appUrl,
      iconUrl: first.iconUrl,
      country: first.country,
      matchedName: first.matchedName,
      score: first.score,
      results: uniqueResults,
    }
  }

  return {
    ok: false as const,
    error: 'Иконка не найдена в App Store',
  }
}

async function findAppStoreIconsByCountry(query: string, country: string) {
  const searchResponse = await fetch(
    `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=${country}&media=software&entity=software&limit=15`,
    { signal: AbortSignal.timeout(8_000) },
  )

  if (!searchResponse.ok) {
    return { ok: false as const, error: 'Иконка не найдена в App Store' }
  }

  const searchPayload = (await searchResponse.json()) as { results?: AppStoreSearchResult[] }
  const relevantCandidates = (searchPayload.results ?? [])
    .map((app) => ({
      ...app,
      score: getRelevanceScore(query, app),
    }))
    .filter((app) => app.score >= MIN_RELEVANCE_SCORE && app.trackViewUrl)
    .sort((a, b) => b.score - a.score)
    .slice(0, 15)

  if (relevantCandidates.length === 0) {
    return { ok: false as const, error: 'Иконка не найдена в App Store' }
  }

  const resolved = relevantCandidates.map((candidate) => {
    const iconUrl = getAppStoreArtworkUrl(candidate)

    if (!iconUrl) {
      return null
    }

    return {
      title: candidate.trackName ?? query,
      appUrl: candidate.trackViewUrl ?? '',
      iconUrl,
      country,
      matchedName: candidate.trackName ?? '',
      bundleId: candidate.bundleId ?? '',
      score: candidate.score,
    }
  })

  const results = deduplicateAppStoreResults(
    resolved.filter((value): value is NonNullable<typeof value> => Boolean(value)),
  )

  if (results.length === 0) {
    return { ok: false as const, error: 'Иконка не найдена в App Store' }
  }

  return {
    ok: true as const,
    title: results[0].title,
    appUrl: results[0].appUrl,
    iconUrl: results[0].iconUrl,
    country,
    matchedName: results[0].matchedName,
    score: results[0].score,
    results,
  }
}

async function findOfficialSiteIcons(rawUrl: string, title: string) {
  const pageUrl = await resolveOfficialSiteUrl(rawUrl, title)
  const [siteCandidates, iconifyCandidates] = await Promise.all([
    pageUrl ? findDeclaredSiteIcons(pageUrl.toString()) : Promise.resolve([]),
    findIconifyBrandIcons(title, rawUrl),
  ])
  const candidates = [
    // A declared icon belongs to the supplied site. Catalogue matches are only
    // suggestions and must never outrank that direct evidence.
    ...siteCandidates.map((candidate) => ({ ...candidate, score: candidate.score + 1_200 })),
    ...iconifyCandidates,
  ]
  const results = candidates
    .sort((left, right) => right.score - left.score)
    .filter((candidate, index, list) => list.findIndex((item) => item.iconUrl === candidate.iconUrl) === index)
    .slice(0, 5)

  return {
    ok: results.length > 0,
    ...(results.length > 0 ? {} : { error: 'Не удалось найти качественные иконки' }),
    results,
  }
}

async function findDeclaredSiteIcons(pageUrl: string) {
  try {
    const response = await fetch(pageUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15' },
      signal: AbortSignal.timeout(7000),
    })
    if (!response.ok) {
      return []
    }

    const html = await response.text()
    const siteTitle = getPageIconTitle(html, response.url)
    const candidates: Array<{ iconUrl: string; score: number; title?: string }> = []
    for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
      const tag = match[0]
      const rel = readHtmlAttribute(tag, 'rel').toLowerCase()
      const href = readHtmlAttribute(tag, 'href')
      if (!href || !/(apple-touch-icon|manifest|(^|\s)icon(?:\s|$)|shortcut icon)/i.test(rel)) continue

      const resolvedUrl = new URL(href, response.url).toString()
      if (/manifest/i.test(rel) || /\.webmanifest(?:$|[?#])/i.test(resolvedUrl)) {
        candidates.push(...await findManifestIcons(resolvedUrl))
      } else {
        const sizes = readHtmlAttribute(tag, 'sizes')
        const largestSize = Math.max(...Array.from(sizes.matchAll(/(\d+)x(\d+)/g), (item) => Number(item[1])), 0)
        const score = /apple-touch-icon/i.test(rel) ? 300 : /svg/i.test(resolvedUrl) ? 220 : largestSize >= 128 ? 180 : 60
        if (score >= 100) candidates.push({ iconUrl: resolvedUrl, score, title: siteTitle })
      }
    }

    return candidates
      .sort((left, right) => right.score - left.score)
      .filter((candidate, index, list) => list.findIndex((item) => item.iconUrl === candidate.iconUrl) === index)
      .slice(0, 2)
  } catch {
    return []
  }
}

async function findIconifyBrandIcons(title: string, rawUrl: string) {
  const queries = getNetworkIconSearchQueries(title, rawUrl)
  const iconNames = new Set<string>()

  await Promise.all(queries.map(async (query) => {
    try {
      const response = await fetch(
        `https://api.iconify.design/search?query=${encodeURIComponent(query)}&prefixes=simple-icons,logos,fa6-brands,skill-icons,devicon&limit=32`,
        { signal: AbortSignal.timeout(5000) },
      )
      if (!response.ok) return
      const payload = await response.json() as { icons?: string[] }
      payload.icons?.forEach((name) => iconNames.add(name))
    } catch {
      // This is an additive source. Other providers remain useful if it is down.
    }
  }))

  const normalizedQueries = queries.map(normalizeNetworkIconQuery).filter(Boolean)
  return Array.from(iconNames)
    .map((name) => ({
      iconUrl: `https://api.iconify.design/${name}.svg`,
      score: getIconifyBrandScore(name, normalizedQueries),
      title: getIconifyIconTitle(name),
    }))
    .filter((candidate) => candidate.score >= 420)
    .sort((left, right) => right.score - left.score)
    .slice(0, 3)
}

function getPageIconTitle(html: string, pageUrl: string) {
  const ogSiteName = /<meta\b[^>]*(?:property|name)=["']og:site_name["'][^>]*content=["']([^"']+)["']/i.exec(html)?.[1]
    ?? /<meta\b[^>]*content=["']([^"']+)["'][^>]*(?:property|name)=["']og:site_name["']/i.exec(html)?.[1]
  const documentTitle = /<title[^>]*>([^<]+)<\/title>/i.exec(html)?.[1]
  return (ogSiteName ?? documentTitle ?? new URL(pageUrl).hostname.replace(/^www\./i, '')).trim()
}

function getIconifyIconTitle(name: string) {
  return name.slice(name.indexOf(':') + 1)
    .split(/[-_]+/)
    .map((part) => part ? part[0].toUpperCase() + part.slice(1) : '')
    .join(' ')
}

const NON_BRAND_NETWORK_TERMS = new Set([
  'app', 'biz', 'com', 'edu', 'gov', 'info', 'io', 'me', 'mobi', 'mos',
  'net', 'org', 'pro', 'ru', 'su', 'tv', 'uk', 'us', 'www',
])

function isUsefulNetworkTerm(value: string, minimumLength = 4) {
  const normalized = normalizeNetworkIconQuery(value)
  return normalized.length >= minimumLength && !NON_BRAND_NETWORK_TERMS.has(normalized)
}

function getNetworkIconSearchQueries(title: string, rawUrl: string) {
  const hostname = toHttpUrl(rawUrl)?.hostname.replace(/^www\./i, '') ?? ''
  const titleParts = title.trim().split(/[\s._\-/]+/u).filter((part) => isUsefulNetworkTerm(part))
  const normalizedTitle = title.trim().replace(/[._\-/]+/g, ' ').replace(/\s+/g, ' ').trim()
  const domainParts = hostname.split('.').filter((part) => isUsefulNetworkTerm(part))
  return Array.from(new Set([
    title.trim().length >= 3 ? title.trim() : '',
    normalizedTitle.length >= 3 ? normalizedTitle : '',
    titleParts.slice(0, 2).join(' '),
    ...titleParts,
    ...domainParts,
  ].filter(Boolean))).slice(0, 6)
}

function getIconifyBrandScore(name: string, normalizedQueries: string[]) {
  const iconName = normalizeNetworkIconQuery(name.slice(name.indexOf(':') + 1))
  const queryScore = Math.max(0, ...normalizedQueries.map((query) => {
    if (iconName === query) return 1000
    // A three-character abbreviation (for example «ВШЭ») is too ambiguous for
    // substring search. Keep exact brand matches, reject fuzzy catalogue noise.
    if (query.length < 4) return 0
    if (iconName.startsWith(query) || query.startsWith(iconName)) return 820
    if (iconName.includes(query) || query.includes(iconName)) return 650
    return 0
  }))
  const collectionBonus = name.startsWith('logos:') ? 80 : name.startsWith('simple-icons:') ? 60 : 0
  return queryScore + collectionBonus
}

function normalizeNetworkIconQuery(value: string) {
  return value.toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
}

async function resolveOfficialSiteUrl(rawUrl: string, title: string) {
  const suppliedUrl = toHttpUrl(rawUrl)
  if (suppliedUrl) return suppliedUrl
  if (!title) return undefined

  try {
    const response = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(`${title} official site`)}&format=json&no_html=1`, {
      signal: AbortSignal.timeout(5000),
    })
    const payload = await response.json() as { AbstractURL?: string }
    return toHttpUrl(payload.AbstractURL ?? '')
  } catch {
    return undefined
  }
}

async function findManifestIcons(manifestUrl: string) {
  try {
    const response = await fetch(manifestUrl, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) return []
    const manifest = await response.json() as { icons?: Array<{ src?: string; sizes?: string; type?: string }> }
    return (manifest.icons ?? []).flatMap((icon) => {
      if (!icon.src) return []
      const largestSize = Math.max(...Array.from((icon.sizes ?? '').matchAll(/(\d+)x(\d+)/g), (item) => Number(item[1])), 0)
      if (largestSize && largestSize < 96) return []
      return [{ iconUrl: new URL(icon.src, response.url).toString(), score: largestSize >= 192 ? 260 : 170 }]
    })
  } catch {
    return []
  }
}

function readHtmlAttribute(tag: string, name: string) {
  const match = new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i').exec(tag)
  return match?.[1] ?? ''
}

function toHttpUrl(value: string) {
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    return /^https?:$/.test(url.protocol) ? url : undefined
  } catch {
    return undefined
  }
}

function getAppStoreArtworkUrl(app: AppStoreSearchResult) {
  const artworkUrl = app.artworkUrl512 ?? app.artworkUrl100 ?? app.artworkUrl60
  return artworkUrl ? normalizeMzstaticIconSize(artworkUrl) : null
}

function deduplicateAppStoreResults<T extends { bundleId: string; appUrl: string; iconUrl: string; score: number }>(results: T[]) {
  const seenArtwork = new Set<string>()
  const seenApps = new Set<string>()

  return results
    .sort((left, right) => right.score - left.score)
    .filter((result) => {
      const appKey = getAppStoreProductKey(result.bundleId) || result.appUrl
      const artworkKey = getAppStoreArtworkKey(result.iconUrl)
      if ((appKey && seenApps.has(appKey)) || seenArtwork.has(artworkKey)) return false
      if (appKey) seenApps.add(appKey)
      seenArtwork.add(artworkKey)
      return true
    })
}

function getAppStoreArtworkKey(iconUrl: string) {
  try {
    const url = new URL(iconUrl)
    return url.pathname
      .replace(/\/(?:100|120|180|400|512)x(?:100|120|180|400|512)bb(?:-\d+)?(?=\.)/i, '/artwork')
      .replace(/\.(?:webp|png|jpe?g)$/i, '')
  } catch {
    return iconUrl
  }
}

function getAppStoreProductKey(bundleId: string) {
  return bundleId.trim().replace(/[A-Z]{2}$/, '')
}

function getRelevanceScore(query: string, app: AppStoreSearchResult) {
  const normalizedQuery = normalizeForMatch(query)
  const track = normalizeForMatch(app.trackName)
  const seller = normalizeForMatch(app.sellerName)
  const bundle = normalizeForMatch(app.bundleId)

  if (!normalizedQuery) {
    return 0
  }

  let score = 0

  score += getFieldScore(normalizedQuery, track, 120, 95, 65)
  score += getFieldScore(normalizedQuery, seller, 40, 28, 14)
  score += getFieldScore(normalizedQuery, bundle, 42, 30, 18)

  if (track.includes('studio') && normalizedQuery === 'youtube') {
    score -= 55
  }

  if (track.includes('music') && !normalizedQuery.includes('music')) {
    score -= 18
  }

  return Math.max(score, 0)
}

function getFieldScore(query: string, value: string, exact: number, startsWith: number, includes: number) {
  if (!value) {
    return 0
  }

  if (value === query) {
    return exact
  }

  if (value.startsWith(query)) {
    return startsWith
  }

  if (value.includes(query)) {
    return includes
  }

  return 0
}

function normalizeForMatch(value: string | undefined) {
  if (!value) {
    return ''
  }

  return value
    .toLowerCase()
    .trim()
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
}

function normalizeMzstaticIconSize(url: string | null) {
  if (!url) {
    return null
  }

  return url.replace(/\/(?:100|120|180|512)x(?:100|120|180|512)bb(?:-\d+)?(?=\.)/i, '/400x400bb-75')
}

function saveIconFile(buffer: Buffer, fileNameHeader: string | undefined, contentType: string | undefined) {
  mkdirSync(ICONS_PUBLIC_DIR, { recursive: true })

  const extension = resolveExtension(fileNameHeader, contentType)
  const fileName = `icon-${randomUUID()}${extension}`
  const filePath = resolve(ICONS_PUBLIC_DIR, fileName)

  writeFileSync(filePath, buffer)

  return `${ICON_PATH_PREFIX}${fileName}`
}

function saveBackgroundFile(buffer: Buffer, fileNameHeader: string | undefined, contentType: string | undefined) {
  mkdirSync(BACKGROUNDS_PUBLIC_DIR, { recursive: true })

  const extension = resolveBackgroundExtension(fileNameHeader, contentType)
  const fileName = `background-${randomUUID()}${extension}`
  const filePath = resolve(BACKGROUNDS_PUBLIC_DIR, fileName)

  writeFileSync(filePath, buffer)

  return `${BACKGROUND_PATH_PREFIX}${fileName}`
}

function resolveExtension(fileNameHeader: string | undefined, contentType: string | undefined) {
  const decodedName = fileNameHeader ? decodeURIComponent(fileNameHeader) : ''
  const fileExtension = extname(decodedName).toLowerCase()

  if (ALLOWED_EXTENSIONS.has(fileExtension)) {
    return fileExtension
  }

  const mappedContentType = getExtensionByContentType(contentType)

  if (mappedContentType) {
    return mappedContentType
  }

  return '.png'
}

function resolveBackgroundExtension(fileNameHeader: string | undefined, contentType: string | undefined) {
  const decodedName = fileNameHeader ? decodeURIComponent(fileNameHeader) : ''
  const fileExtension = extname(decodedName).toLowerCase()

  if (ALLOWED_BACKGROUND_EXTENSIONS.has(fileExtension)) {
    return fileExtension
  }

  return getExtensionByContentType(contentType) ?? '.png'
}

function getExtensionByContentType(contentType: string | undefined) {
  switch (contentType?.split(';')[0]?.trim().toLowerCase()) {
    case 'image/png':
      return '.png'
    case 'image/jpeg':
      return '.jpg'
    case 'image/gif':
      return '.gif'
    case 'image/webp':
      return '.webp'
    case 'image/svg+xml':
      return '.svg'
    case 'image/x-icon':
    case 'image/vnd.microsoft.icon':
      return '.ico'
    case 'image/bmp':
      return '.bmp'
    case 'image/avif':
      return '.avif'
    case 'video/mp4':
      return '.mp4'
    case 'video/webm':
      return '.webm'
    case 'video/quicktime':
      return '.mov'
    default:
      return null
  }
}

function isSafeIconPath(value: string | undefined): value is string {
  if (typeof value !== 'string' || !value.startsWith(ICON_PATH_PREFIX)) {
    return false
  }

  if (value.includes('..') || value.includes('\\') || value.includes('\0')) {
    return false
  }

  const fileName = value.slice(ICON_PATH_PREFIX.length)

  return fileName.length > 0 && resolve(ICONS_PUBLIC_DIR, fileName).startsWith(`${ICONS_PUBLIC_DIR}/`)
}

function getHeaderValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function parseDeleteRequest(rawBody: string) {
  try {
    return JSON.parse(rawBody) as { path?: string }
  } catch {
    throw new Error('Invalid JSON body')
  }
}

function parseSettingsRequest(rawBody: string) {
  try {
    return JSON.parse(rawBody) as Partial<AppSettingsPayload>
  } catch {
    throw new Error('Invalid JSON body')
  }
}

function parseRemoteIconRequest(rawBody: string) {
  try {
    return JSON.parse(rawBody) as { url?: string }
  } catch {
    throw new Error('Invalid JSON body')
  }
}

function parseCacheIconRequest(rawBody: string) {
  try {
    return JSON.parse(rawBody) as { iconUrl?: string; itemId?: string }
  } catch {
    throw new Error('Invalid JSON body')
  }
}

function parseExportRequest(rawBody: string) {
  try {
    const payload = JSON.parse(rawBody) as {
      spaces?: unknown
      activeSpaceId?: unknown
      settings?: unknown
    }

    return payload
  } catch {
    throw new Error('Invalid JSON body')
  }
}

function parseImportRequest(rawBody: string) {
  try {
    const payload = JSON.parse(rawBody) as { file?: unknown }
    return payload.file
  } catch {
    throw new Error('Invalid JSON body')
  }
}

async function cacheRemoteIconFile(iconUrl: string) {
  mkdirSync(ICON_CACHE_PUBLIC_DIR, { recursive: true })

  const hash = createHash('sha256').update(iconUrl).digest('hex').slice(0, 16)

  if (iconUrl.startsWith('data:image/')) {
    const { buffer, contentType } = decodeDataImageUrl(iconUrl)
    const extension = getExtensionByContentType(contentType) ?? '.png'
    const fileName = `icon-${hash}${extension}`
    const filePath = resolve(ICON_CACHE_PUBLIC_DIR, fileName)

    if (!existsSync(filePath)) {
      writeFileSync(filePath, buffer)
    }

    return `${ICON_CACHE_PATH_PREFIX}${fileName}`
  }

  if (!/^https?:\/\//i.test(iconUrl)) {
    throw new Error('Failed to download remote icon')
  }

  const response = await fetch(iconUrl, {
    redirect: 'follow',
    signal: AbortSignal.timeout(8_000),
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    },
  })

  if (!response.ok) {
    throw new Error('Failed to download remote icon')
  }

  const contentType = response.headers.get('content-type') ?? undefined
  const extension = getExtensionByContentType(contentType) ?? resolveExtension(response.url || iconUrl, contentType)
  const fileName = `icon-${hash}${extension}`
  const filePath = resolve(ICON_CACHE_PUBLIC_DIR, fileName)

  if (existsSync(filePath)) {
    return `${ICON_CACHE_PATH_PREFIX}${fileName}`
  }

  const arrayBuffer = await response.arrayBuffer()
  const buffer = Buffer.from(arrayBuffer)
  writeFileSync(filePath, buffer)

  return `${ICON_CACHE_PATH_PREFIX}${fileName}`
}

async function buildLauneyExport(payload: {
  spaces?: unknown
  activeSpaceId?: unknown
  settings?: unknown
}): Promise<LauneyExportPayload> {
  const spaces = sanitizeExportSpaces(payload.spaces)
  const activeSpaceId =
    typeof payload.activeSpaceId === 'string' && payload.activeSpaceId.trim()
      ? payload.activeSpaceId
      : spaces[0]?.id ?? 'main'
  const settings = sanitizeSettingsPayload((payload.settings as Partial<AppSettingsPayload> | undefined) ?? {})
  const warnings: string[] = []

  const normalizedSpaces = await normalizeSpacesIconsForExport(spaces, warnings)
  const icons = collectExportIcons(normalizedSpaces)
  const iconAssets = await readIconsAsBase64(icons, warnings)
  const backgroundPaths = new Set<string>()
  for (const background of [settings.background, ...normalizedSpaces.map((space) => space.background)]) {
    if (background && 'value' in background && typeof background.value === 'string' && background.value.startsWith(BACKGROUND_PATH_PREFIX)) {
      backgroundPaths.add(background.value)
    }
  }
  const backgroundAssets: Record<string, { mimeType: string; data: string }> = {}
  for (const path of backgroundPaths) {
    const localPath = toBackgroundFsPath(path)
    if (!localPath || !existsSync(localPath)) {
      warnings.push(`Файл фона не найден: ${path}`)
      continue
    }
    try {
      backgroundAssets[path] = { mimeType: getMimeTypeFromExtension(extname(localPath).toLowerCase()), data: readFileSync(localPath).toString('base64') }
    } catch {
      warnings.push(`Не удалось прочитать фон: ${path}`)
    }
  }

  return {
    version: LAUNEY_EXPORT_VERSION,
    app: 'Launey',
    exportedAt: new Date().toISOString(),
    settings,
    spaces: normalizedSpaces,
    activeSpaceId,
    assets: {
      icons: iconAssets,
      backgrounds: backgroundAssets,
    },
    warnings: warnings.length > 0 ? warnings : undefined,
  }
}

async function applyLauneyImport(filePayload: unknown) {
  const parsed = validateLauneyImport(filePayload)
  const restoredIcons = await restoreIconAssets(parsed.assets?.icons ?? {})
  let restoredBackgrounds = 0
  for (const [path, asset] of Object.entries(parsed.assets?.backgrounds ?? {})) {
    const target = toBackgroundFsPath(path)
    if (!target || typeof asset?.data !== 'string') throw new Error('Invalid background asset')
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, Buffer.from(asset.data, 'base64'))
    restoredBackgrounds += 1
  }
  const settings = sanitizeSettingsPayload(parsed.settings)
  writeSettingsFile(settings)

  return {
    ok: true,
    spaces: parsed.spaces,
    activeSpaceId: parsed.activeSpaceId,
    settings,
    restoredIcons,
    restoredBackgrounds,
    warnings: parsed.warnings ?? [],
  }
}

function validateLauneyImport(value: unknown): LauneyExportPayload {
  if (!value || typeof value !== 'object') {
    throw new Error('Invalid import payload')
  }

  const payload = value as Partial<LauneyExportPayload>

  if (payload.app !== 'Launey') {
    throw new Error('Invalid import payload')
  }

  if (typeof payload.version !== 'number') {
    throw new Error('Invalid import payload')
  }

  if (!Array.isArray(payload.spaces)) {
    throw new Error('Invalid import payload')
  }

  return {
    version: payload.version,
    app: payload.app,
    exportedAt: typeof payload.exportedAt === 'string' ? payload.exportedAt : new Date().toISOString(),
    settings: sanitizeSettingsPayload((payload.settings as Partial<AppSettingsPayload> | undefined) ?? {}),
    spaces: sanitizeExportSpaces(payload.spaces),
    activeSpaceId:
      typeof payload.activeSpaceId === 'string' && payload.activeSpaceId.trim()
        ? payload.activeSpaceId
        : sanitizeExportSpaces(payload.spaces)[0]?.id ?? 'main',
    assets: {
      icons: payload.assets?.icons ?? {},
      backgrounds: payload.assets?.backgrounds ?? {},
    },
    warnings: Array.isArray(payload.warnings) ? payload.warnings.filter((entry): entry is string => typeof entry === 'string') : [],
  }
}

function sanitizeExportSpaces(value: unknown): ExportSpace[] {
  if (!Array.isArray(value)) {
    return []
  }

  return value
    .map((entry) => sanitizeExportSpace(entry))
    .filter((entry): entry is ExportSpace => entry !== null)
}

function sanitizeExportSpace(value: unknown): ExportSpace | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const payload = value as Partial<ExportSpace>
  if (typeof payload.id !== 'string' || typeof payload.title !== 'string' || !Array.isArray(payload.items)) {
    return null
  }

  const items = payload.items
    .map((item) => sanitizeExportItem(item))
    .filter((item): item is ExportUrlItem | ExportFolderItem => item !== null)

  return {
    id: payload.id,
    title: payload.title,
    background: payload.background,
    items,
  }
}

function sanitizeExportItem(value: unknown): ExportUrlItem | ExportFolderItem | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const payload = value as
    | (Partial<ExportUrlItem> & { type?: 'url' })
    | (Partial<ExportFolderItem> & { type?: 'folder' })
  if (payload.type === 'url') {
    if (
      typeof payload.id !== 'string' ||
      typeof payload.title !== 'string' ||
      typeof payload.url !== 'string'
    ) {
      return null
    }

    return {
      type: 'url',
      id: payload.id,
      title: payload.title,
      url: payload.url,
      icon: typeof payload.icon === 'string' ? payload.icon : '',
      addFrame: typeof payload.addFrame === 'boolean' ? payload.addFrame : true,
      iconCustomization: sanitizeIconCustomization(payload.iconCustomization),
      restoreOrigin:
        payload.restoreOrigin &&
        typeof payload.restoreOrigin === 'object' &&
        typeof payload.restoreOrigin.spaceId === 'string' &&
        typeof payload.restoreOrigin.tileIndex === 'number'
          ? {
              spaceId: payload.restoreOrigin.spaceId,
              tileIndex: payload.restoreOrigin.tileIndex,
            }
          : undefined,
    }
  }

  if (payload.type === 'folder') {
    if (typeof payload.id !== 'string' || typeof payload.title !== 'string' || !Array.isArray(payload.items)) {
      return null
    }

    const items = payload.items
      .map((item) => sanitizeExportItem(item))
      .filter((item): item is ExportUrlItem => Boolean(item && item.type === 'url'))

    return {
      type: 'folder',
      id: payload.id,
      title: payload.title,
      icon: typeof payload.icon === 'string' ? payload.icon : '',
      items,
    }
  }

  return null
}

function sanitizeIconCustomization(value: unknown): IconCustomization | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }

  const payload = value as Partial<IconCustomization>
  if (
    typeof payload.scale !== 'number' ||
    typeof payload.hasBackground !== 'boolean' ||
    typeof payload.backgroundColor !== 'string'
  ) {
    return undefined
  }

  return {
    // Keep both the legacy v2 and current v3 scale values.  The native
    // importer uses the same rule, so export/import behaves identically in
    // development and in the packaged app.
    version: 3,
    scale: payload.version === 2 || payload.version === 3 ? Math.min(120, Math.max(50, payload.scale)) : 100,
    hasBackground: payload.hasBackground,
    backgroundColor: /^#[0-9a-fA-F]{6}$/.test(payload.backgroundColor) ? payload.backgroundColor : '#00FFF4',
    volumeAlpha: clampNumber(payload.volumeAlpha, 0, 100, 30),
    volumePlacement: payload.volumePlacement === 'below' || payload.volumePlacement === 'above' ? payload.volumePlacement : 'above',
    edgeAlpha: clampNumber(payload.edgeAlpha, 0, 100, 50),
    edgeThickness: clampDecimal(payload.edgeThickness, 0, 3, 1.5, 1),
  }
}

function clampNumber(value: number | undefined, min: number, max: number, fallback: number) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return fallback
  }

  return Math.min(max, Math.max(min, value))
}

function clampDecimal(value: number | undefined, min: number, max: number, fallback: number, decimals: number) {
  const normalized = clampNumber(value, min, max, fallback)
  const factor = 10 ** decimals
  return Math.round(normalized * factor) / factor
}

async function normalizeSpacesIconsForExport(spaces: ExportSpace[], warnings: string[]) {
  const normalizedSpaces: ExportSpace[] = []

  for (const space of spaces) {
    const items: Array<ExportUrlItem | ExportFolderItem> = []

    for (const item of space.items) {
      if (item.type === 'url') {
        items.push({
          ...item,
          icon: await normalizeExportIcon(item.icon, warnings),
        })
        continue
      }

      items.push({
        ...item,
        icon: await normalizeExportIcon(item.icon ?? '', warnings),
        items: await Promise.all(
          item.items.map(async (folderItem) => ({
            ...folderItem,
            icon: await normalizeExportIcon(folderItem.icon, warnings),
          })),
        ),
      })
    }

    normalizedSpaces.push({ ...space, items })
  }

  return normalizedSpaces
}

async function normalizeExportIcon(icon: string, warnings: string[]) {
  const trimmed = icon.trim()
  if (!trimmed || trimmed.startsWith('blob:')) {
    return ''
  }

  if (trimmed.startsWith(ICON_PATH_PREFIX) || trimmed.startsWith(ICON_CACHE_PATH_PREFIX)) {
    return trimmed
  }

  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('data:image/')) {
    try {
      return await cacheRemoteIconFile(trimmed)
    } catch {
      warnings.push(`Не удалось закешировать remote icon: ${trimmed}`)
      return trimmed
    }
  }

  return trimmed
}

function collectExportIcons(spaces: ExportSpace[]) {
  const icons = new Set<string>()

  for (const space of spaces) {
    for (const item of space.items) {
      if (item.type === 'url') {
        if (item.icon.startsWith(ICON_PATH_PREFIX) || item.icon.startsWith(ICON_CACHE_PATH_PREFIX)) {
          icons.add(item.icon)
        }
        continue
      }

      if (item.icon && (item.icon.startsWith(ICON_PATH_PREFIX) || item.icon.startsWith(ICON_CACHE_PATH_PREFIX))) {
        icons.add(item.icon)
      }

      for (const folderItem of item.items) {
        if (folderItem.icon.startsWith(ICON_PATH_PREFIX) || folderItem.icon.startsWith(ICON_CACHE_PATH_PREFIX)) {
          icons.add(folderItem.icon)
        }
      }
    }
  }

  return icons
}

async function readIconsAsBase64(iconPaths: Set<string>, warnings: string[]) {
  const result: Record<string, { mimeType: string; data: string }> = {}

  for (const iconPath of iconPaths) {
    const localPath = toIconFsPath(iconPath)
    if (!localPath || !existsSync(localPath)) {
      warnings.push(`Файл иконки не найден: ${iconPath}`)
      continue
    }

    try {
      const buffer = readFileSync(localPath)
      const mimeType = getMimeTypeFromExtension(extname(localPath).toLowerCase())
      result[iconPath] = {
        mimeType,
        data: buffer.toString('base64'),
      }
    } catch {
      warnings.push(`Не удалось прочитать иконку: ${iconPath}`)
    }
  }

  return result
}

async function restoreIconAssets(icons: Record<string, { mimeType: string; data: string }>) {
  let restored = 0

  for (const [iconPath, payload] of Object.entries(icons)) {
    const targetPath = toIconFsPath(iconPath)
    if (!targetPath) {
      continue
    }

    mkdirSync(dirname(targetPath), { recursive: true })
    const bytes = Buffer.from(payload.data, 'base64')
    writeFileSync(targetPath, bytes)
    restored += 1
  }

  return restored
}

function toIconFsPath(iconPath: string) {
  if (iconPath.startsWith(ICON_PATH_PREFIX)) {
    const fileName = iconPath.slice(ICON_PATH_PREFIX.length)
    if (!fileName || fileName.includes('..')) {
      return null
    }
    return resolve(ICONS_PUBLIC_DIR, fileName)
  }

  if (iconPath.startsWith(ICON_CACHE_PATH_PREFIX)) {
    const fileName = iconPath.slice(ICON_CACHE_PATH_PREFIX.length)
    if (!fileName || fileName.includes('..')) {
      return null
    }
    return resolve(ICON_CACHE_PUBLIC_DIR, fileName)
  }

  return null
}

function toBackgroundFsPath(backgroundPath: string) {
  if (!backgroundPath.startsWith(BACKGROUND_PATH_PREFIX)) {
    return null
  }

  const fileName = backgroundPath.slice(BACKGROUND_PATH_PREFIX.length)
  if (!fileName || fileName.includes('..')) {
    return null
  }

  return resolve(BACKGROUNDS_PUBLIC_DIR, fileName)
}

function servePersistentAsset(req: IncomingMessage, res: ServerResponse) {
  const pathname = new URL(req.url ?? '/', 'http://localhost').pathname
  const filePath = toIconFsPath(pathname) ?? toBackgroundFsPath(pathname)

  if (!filePath) {
    return false
  }

  try {
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      res.statusCode = 404
      res.end('Not Found')
      return true
    }

    const extension = extname(filePath).toLowerCase()
    if (!ALLOWED_BACKGROUND_EXTENSIONS.has(extension)) {
      res.statusCode = 415
      res.end('Unsupported Media Type')
      return true
    }

    res.writeHead(200, {
      'Content-Type': getMimeTypeFromExtension(extension),
      'Cache-Control': 'no-cache',
    })
    res.end(readFileSync(filePath))
  } catch {
    res.statusCode = 500
    res.end('Failed to read asset')
  }

  return true
}

function getMimeTypeFromExtension(extension: string) {
  switch (extension) {
    case '.webp':
      return 'image/webp'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.png':
      return 'image/png'
    case '.gif':
      return 'image/gif'
    case '.svg':
      return 'image/svg+xml'
    case '.ico':
      return 'image/x-icon'
    case '.bmp':
      return 'image/bmp'
    case '.avif':
      return 'image/avif'
    case '.mp4':
      return 'video/mp4'
    case '.webm':
      return 'video/webm'
    case '.mov':
      return 'video/quicktime'
    case '.m4v':
      return 'video/x-m4v'
    default:
      return 'application/octet-stream'
  }
}

function sendFileJson(res: ServerResponse, fileName: string, payload: unknown) {
  const body = `${JSON.stringify(payload, null, 2)}\n`
  res.statusCode = 200
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
  res.end(body)
}

function decodeDataImageUrl(value: string) {
  const match = value.match(/^data:(image\/[a-z0-9.+-]+)(?:;charset=[^;,]+)?(?:;(base64))?,(.+)$/i)

  if (!match) {
    throw new Error('Failed to download remote icon')
  }

  const [, contentType, encodingFlag, payload] = match

  return {
    contentType,
    buffer:
      encodingFlag === 'base64'
        ? Buffer.from(payload, 'base64')
        : Buffer.from(decodeURIComponent(payload), 'utf8'),
  }
}

function ensureSettingsFile(): AppSettingsPayload {
  mkdirSync(SETTINGS_DATA_DIR, { recursive: true })

  if (!existsSync(SETTINGS_FILE)) {
    writeSettingsFile(DEFAULT_APP_SETTINGS)
    return { ...DEFAULT_APP_SETTINGS }
  }

  try {
    const raw = readFileSync(SETTINGS_FILE, 'utf8')
    const parsed = JSON.parse(raw) as Partial<AppSettingsPayload>
    const sanitized = sanitizeSettingsPayload(parsed)
    writeSettingsFile(sanitized)
    return sanitized
  } catch {
    writeSettingsFile(DEFAULT_APP_SETTINGS)
    return { ...DEFAULT_APP_SETTINGS }
  }
}

function writeSettingsFile(settings: AppSettingsPayload) {
  mkdirSync(SETTINGS_DATA_DIR, { recursive: true })
  writeFileSync(SETTINGS_FILE, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
}

function sanitizeSettingsPayload(payload: Partial<AppSettingsPayload>): AppSettingsPayload {
  if (typeof payload.weatherLocation !== 'string') {
    throw new Error('Invalid settings payload')
  }

  return {
    appearanceTheme: normalizeAppearanceTheme(payload.appearanceTheme),
    searchEngine: normalizeSearchEngine(payload.searchEngine),
    backgroundBlur: normalizeSettingNumber(payload.backgroundBlur),
    backgroundDim: normalizeSettingNumber(payload.backgroundDim),
    dynamicBackground: typeof payload.dynamicBackground === 'boolean' ? payload.dynamicBackground : DEFAULT_APP_SETTINGS.dynamicBackground,
    checkUpdatesOnOpen: normalizeCheckUpdatesOnOpen(payload.checkUpdatesOnOpen),
    weatherLocation: payload.weatherLocation.trim() || DEFAULT_APP_SETTINGS.weatherLocation,
    timeZone: normalizeTimeZone(payload.timeZone),
    language: payload.language === 'en' ? 'en' : 'ru',
    background: normalizeBackground(payload.background),
  }
}

function normalizeSearchEngine(value: unknown): AppSettingsPayload['searchEngine'] {
  return value === 'google' || value === 'yandex' || value === 'duckduckgo' || value === 'bing'
    ? value
    : DEFAULT_APP_SETTINGS.searchEngine
}

function normalizeAppearanceTheme(value: AppSettingsPayload['appearanceTheme'] | undefined) {
  return value === 'light' || value === 'dark' || value === 'system' ? value : DEFAULT_APP_SETTINGS.appearanceTheme
}

function normalizeSettingNumber(value: number | undefined) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new Error('Invalid settings payload')
  }

  return Math.max(0, Math.min(100, value))
}

function normalizeCheckUpdatesOnOpen(value: boolean | undefined) {
  return typeof value === 'boolean' ? value : DEFAULT_APP_SETTINGS.checkUpdatesOnOpen
}

function normalizeBackground(value: Partial<AppSettingsPayload['background']> | undefined): AppSettingsPayload['background'] {
  if (!value || typeof value !== 'object') {
    return { ...DEFAULT_APP_SETTINGS.background }
  }

  const type = typeof value.type === 'string' ? value.type : 'default'
  const backgroundValue =
    'value' in value && typeof value.value === 'string' && value.value.trim() ? value.value.trim() : ''

  if (type === 'default') {
    return { type: 'default' }
  }

  if (
    (type === 'image-url' ||
      type === 'video-url' ||
      type === 'local-image' ||
      type === 'local-video') &&
    backgroundValue
  ) {
    if (type === 'local-image' || type === 'local-video') {
      const normalizedLocalBackground: Extract<
        AppSettingsPayload['background'],
        { type: 'local-image' | 'local-video' }
      > = { type, value: backgroundValue }

      if ('fileName' in value && typeof value.fileName === 'string' && value.fileName.trim()) {
        return { ...normalizedLocalBackground, fileName: value.fileName.trim() }
      }

      return normalizedLocalBackground
    }

    return { type, value: backgroundValue }
  }

  return { ...DEFAULT_APP_SETTINGS.background }
}

function readRequestBody(req: IncomingMessage) {
  return new Promise<Buffer>((resolvePromise, reject) => {
    const chunks: Buffer[] = []

    req.on('data', (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })

    req.on('end', () => {
      resolvePromise(Buffer.concat(chunks))
    })

    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(payload))
}

async function requestSearchSuggestions(engine: string, query: string): Promise<string[]> {
  const upstreamUrl = buildSearchSuggestionsUrl(engine, query)
  const response = await fetch(upstreamUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 Launey/0.1.5' },
    signal: AbortSignal.timeout(5000),
  })

  if (!response.ok) {
    return []
  }

  const payload = (await response.json()) as unknown
  const entries =
    engine === 'duckduckgo' && Array.isArray(payload)
      ? payload.map((entry) =>
          entry && typeof entry === 'object' && 'phrase' in entry ? entry.phrase : entry,
        )
      : Array.isArray(payload) && Array.isArray(payload[1])
        ? payload[1]
        : []

  return entries
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .slice(0, 6)
}

function buildSearchSuggestionsUrl(engine: string, query: string) {
  const encodedQuery = encodeURIComponent(query)

  switch (engine) {
    case 'yandex':
      return `https://suggest.yandex.ru/suggest-ya.cgi?v=4&part=${encodedQuery}`
    case 'duckduckgo':
      return `https://duckduckgo.com/ac/?q=${encodedQuery}`
    case 'bing':
      return `https://api.bing.com/osjson.aspx?query=${encodedQuery}`
    default:
      return `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodedQuery}`
  }
}

function normalizeTimeZone(value: unknown): string {
  if (typeof value !== 'string' || value === 'system') return 'system'
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return value } catch { return 'system' }
}
