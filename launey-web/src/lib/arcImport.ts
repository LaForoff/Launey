import type {FolderTile, Space, UrlTile} from '../types/space'

const DEFAULT_ACCENT = '#8fb8ff'

type RawUrlItem = {
    type?: unknown
    id?: unknown
    title?: unknown
    url?: unknown
    icon?: unknown
    addFrame?: unknown
}

type RawFolderItem = {
    type?: unknown
    id?: unknown
    title?: unknown
    items?: unknown
}

type RawSpace = {
    id?: unknown
    title?: unknown
    items?: unknown
}

type RawArcPayload = {
    spaces?: unknown
}

export function parseArcImportPayload(payload: unknown): Space[] | null {
    if (!payload || typeof payload !== 'object') {
        return null
    }

    const maybePayload = payload as RawArcPayload

    if (!Array.isArray(maybePayload.spaces)) {
        return null
    }

    const spaces = maybePayload.spaces
        .map((space, index) => parseRawSpace(space, index))
        .filter((space): space is Space => Boolean(space))

    return spaces.length > 0 ? spaces : null
}

function parseRawSpace(rawSpace: unknown, index: number): Space | null {
    if (!rawSpace || typeof rawSpace !== 'object') {
        return null
    }

    const maybeSpace = rawSpace as RawSpace
    const id = normalizeString(maybeSpace.id) ?? `arc-space-${index + 1}`
    const title = normalizeString(maybeSpace.title) ?? `Space ${index + 1}`
    const items = Array.isArray(maybeSpace.items) ? maybeSpace.items : []
    const tiles: Space['tiles'] = []
    const used = new Set<string>()
    const pending: Array<{ tile: UrlTile | FolderTile; base: string }> = []

    function reserve(tile: UrlTile | FolderTile, position: string) {
        if (tile.id && !used.has(tile.id)) {
            used.add(tile.id)
        } else {
            pending.push({tile, base: `${id}-${tile.kind}-${position}`})
        }
    }

    items.forEach((item, index) => {
        const tile = parseRawItem(item, index)
        if (!tile) {
            return
        }

        tiles.push(tile)
        reserve(tile, String(index + 1))
        if (tile.kind === 'folder') {
            tile.items.forEach((child, childIndex) => reserve(child, `${index + 1}-${childIndex + 1}`))
        }
    })

    // Keep the first occurrence of every explicit ID. Only generate replacements
    // once all explicit IDs are reserved, including ones later in the input.
    for (const {tile, base} of pending) {
        let candidate = base
        for (let suffix = 2; used.has(candidate); suffix++) {
            candidate = `${base}~${suffix}`
        }
        tile.id = candidate
        used.add(candidate)
    }

    return {
        id,
        title,
        tiles,
    }
}

function parseRawItem(rawItem: unknown, index: number) {
    if (!rawItem || typeof rawItem !== 'object') {
        return null
    }

    const type = normalizeString((rawItem as { type?: unknown }).type)

    if (type === 'url') {
        return parseRawUrlItem(rawItem as RawUrlItem)
    }

    if (type === 'folder') {
        return parseRawFolderItem(rawItem as RawFolderItem, index)
    }

    return null
}

function parseRawUrlItem(rawItem: RawUrlItem): UrlTile | null {
    const href = normalizeString(rawItem.url)

    if (!href) {
        return null
    }

    const title = normalizeString(rawItem.title) ?? getTitleFromUrl(href)

    return {
        id: normalizeString(rawItem.id) ?? '',
        kind: 'url',
        title,
        href,
        accent: DEFAULT_ACCENT,
        icon: '',
        addFrame: rawItem.addFrame === false ? false : true,
    }
}

function parseRawFolderItem(rawItem: RawFolderItem, index: number): FolderTile | null {
    const rawChildren = Array.isArray(rawItem.items) ? rawItem.items : []
    const flatUrls = flattenFolderUrls(rawChildren)

    if (flatUrls.length === 0) {
        return null
    }

    return {
        id: normalizeString(rawItem.id) ?? '',
        kind: 'folder',
        title: normalizeString(rawItem.title) ?? `Папка ${index + 1}`,
        accent: DEFAULT_ACCENT,
        icon: '',
        items: flatUrls,
    }
}

function flattenFolderUrls(rawItems: unknown[]): UrlTile[] {
    const result: UrlTile[] = []

    // Flatten in source order without consuming a call frame per nested folder.
    const stack = [rawItems.values()]

    while (stack.length) {
        const entry = stack[stack.length - 1].next()
        if (entry.done) {
            stack.pop()
            continue
        }

        const raw = entry.value
        if (!raw || typeof raw !== 'object') {
            continue
        }

        const type = normalizeString((raw as { type?: unknown }).type)

        if (type === 'url') {
            const tile = parseRawUrlItem(raw as RawUrlItem)
            if (tile) {
                result.push(tile)
            }
        } else if (type === 'folder') {
            const items = (raw as RawFolderItem).items
            if (Array.isArray(items)) {
                stack.push(items.values())
            }
        }
    }

    return result
}

function normalizeString(value: unknown) {
    if (typeof value !== 'string') {
        return null
    }

    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : null
}

function getTitleFromUrl(rawUrl: string) {
    try {
        return new URL(rawUrl).hostname
    } catch {
        return rawUrl
    }
}

