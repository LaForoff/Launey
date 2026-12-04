import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react'
import { Header } from '../widgets/Header'
import { SearchField } from '../widgets/SearchField'
import { AddUrlModal, type AddUrlPayload } from '../widgets/AddUrlModal'
import { ChangeBackgroundModal } from '../widgets/ChangeBackgroundModal'
import { DeleteFolderModal } from '../widgets/DeleteFolderModal'
import { DeleteUrlModal } from '../widgets/DeleteUrlModal'
import { DeleteSpaceModal } from '../widgets/DeleteSpaceModal'
import { FolderContextMenu } from '../widgets/FolderContextMenu'
import { CreateSpaceModal } from '../widgets/CreateSpaceModal'
import { CreateFolderModal, type FolderSelectionRef } from '../widgets/CreateFolderModal'
import { EditSpacesOrderModal } from '../widgets/EditSpacesOrderModal'
import { SpaceMenu } from '../widgets/SpaceMenu'
import { SettingsWindow, type SettingsSection } from '../widgets/SettingsWindow'
import { ReleaseChangelogModal } from '../widgets/ReleaseChangelogModal'
import { PersistentModalBackdrop } from '../widgets/PersistentModalBackdrop'
import { ModalPortal } from '../widgets/ModalPortal'
import { Toast, type ToastMessage } from '../widgets/Toast'
import { UrlContextMenu } from '../widgets/UrlContextMenu'
import { TileGrid } from '../tiles/TileGrid'
import { SpaceDots } from '../spaces/SpaceDots'
import { FolderModal } from '../folder/FolderModal'
import { FlowingGradientBackground, LAUNEY_FLOW_COLORS } from '../widgets/FlowingGradientBackground'
import { useSpacesStorage } from '../../hooks/useSpacesStorage'
import type { FolderTile as FolderTileType, Space, SpaceBackground, UrlTile } from '../../types/space'
import {
  cacheRemoteIcon,
  deleteIcon,
  isCachedIconPath,
  isLocalUserIconPath,
  uploadIcon,
} from '../../lib/iconApi'
import {
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  loadAppSettingsFromLocalStorage,
  saveAppSettings,
  saveAppSettingsToLocalStorage,
  sanitizeAppSettings,
  type AppSettings,
} from '../../lib/settingsApi'
import { getTileFallbackIcon } from '../../lib/urlTile'
import { rememberFolderOrigin, restoreFolderItems } from '../../lib/folderRestore'
import { fromLauneyExportSpaces, toLauneyExportSpaces, type LauneyExportFile } from '../../lib/launeySync'
import {
  createAutomaticBackup,
  downloadLauneyExport,
  exportLauneyData,
  importLauneyData,
  pullLauneyDataFromICloud,
  pushLauneyDataToICloud,
  selectICloudDriveFolder,
} from '../../lib/syncApi'
import { GearSix, SquaresFour } from '@phosphor-icons/react'
import { APP_VERSION } from '../../config/buildInfo'
import './Shell.css'

// Kept for a later, deliberately profiled replacement of the dynamic wallpaper.
// The current blur-and-blend implementation is too expensive for a full-screen surface.
const ENABLE_DYNAMIC_WALLPAPER_EXPERIMENT = false

const ADAPTIVE_WALLPAPER_ACCENT = true
const WALLPAPER_ACCENT_FALLBACK: RgbColor = { r: 90, g: 98, b: 112 }
const STATIC_WALLPAPER_BROWSER_TINT: RgbColor = { r: 11, g: 15, b: 24 }
const SLIDER_ACCENT_FALLBACK: RgbColor = { r: 0, g: 127, b: 255 }
const NEUTRAL_ACCENT_RGB = formatRgbCss(WALLPAPER_ACCENT_FALLBACK)
const NEUTRAL_SLIDER_RGB = formatRgbCss(SLIDER_ACCENT_FALLBACK)
const SEEN_RELEASE_CHANGELOG_VERSION_KEY = 'launey-seen-release-changelog-version'
const FALLBACK_BACKGROUND: SpaceBackground = { type: 'default' }

const ICLOUD_DRIVE_ACKNOWLEDGED_VERSION_KEY = 'launey-icloud-drive-acknowledged-version'
let hasWarnedAboutAccentExtraction = false
export type ICloudDriveState = 'current' | 'remoteChanges' | 'localChanges' | 'error' | 'inactive'

interface ICloudDriveUpdate {
  file: LauneyExportFile
  version: string
}

interface ShellProps {
  spaces: Space[]
  activeSpaceIndex: number
  autoFocusSearch?: boolean
  externalModalOpen?: boolean
  settingsOpenRequest?: {
    key: number
    section: SettingsSection
  } | null
  onOpenWhatsNew?: () => void
}

export function Shell({
  spaces,
  activeSpaceIndex,
  autoFocusSearch = false,
  externalModalOpen = false,
  settingsOpenRequest = null,
  onOpenWhatsNew,
}: ShellProps) {
  const {
    spaces: localSpaces,
    setSpaces,
    persistSpaces,
    persistActiveSpaceId,
    activeSpaceIndex: currentSpaceIndex,
    setActiveSpaceId,
    isHydrated: areSpacesHydrated,
  } = useSpacesStorage(spaces, activeSpaceIndex)
  const [urlModal, setUrlModal] = useState<{
    isOpen: boolean
    mode: 'add' | 'edit'
    tile?: UrlTile
    folderId?: string
  }>({ isOpen: false, mode: 'add' })
  const [spaceMenu, setSpaceMenu] = useState<{ x: number; y: number; source: 'action-bar' | 'grid' } | null>(null)
  const [urlMenu, setUrlMenu] = useState<{
    x: number
    y: number
    tile: UrlTile
    folderId?: string
  } | null>(null)
  const [folderMenu, setFolderMenu] = useState<{
    x: number
    y: number
    tile: FolderTileType
  } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{
    tile: UrlTile
    folderId?: string
  } | null>(null)
  const [folderDeleteTarget, setFolderDeleteTarget] = useState<FolderTileType | null>(null)
  const [folderModalState, setFolderModalState] = useState<{
    folderId: string | null
    isOpen: boolean
    sourceRect: { left: number; top: number; width: number; height: number } | null
  }>({
    folderId: null,
    isOpen: false,
    sourceRect: null,
  })
  const [isFolderModalEditMode, setIsFolderModalEditMode] = useState(false)
  const [isFolderHiddenForBuilder, setIsFolderHiddenForBuilder] = useState(false)
  const [isBackgroundModalOpen, setIsBackgroundModalOpen] = useState(false)
  const [isDeleteSpaceModalOpen, setIsDeleteSpaceModalOpen] = useState(false)
  const [isCreateSpaceModalOpen, setIsCreateSpaceModalOpen] = useState(false)
  const [folderBuilderModal, setFolderBuilderModal] = useState<{
    isOpen: boolean
    mode: 'create' | 'edit'
    folderId: string | null
  }>({
    isOpen: false,
    mode: 'create',
    folderId: null,
  })
  const [isEditSpacesModalOpen, setIsEditSpacesModalOpen] = useState(false)
  const [toast, setToast] = useState<ToastMessage | null>(null)
  const [dragOffsetPx, setDragOffsetPx] = useState(0)
  const [isTrackDragging, setIsTrackDragging] = useState(false)
  const [isTileDragging, setIsTileDragging] = useState(false)
  const [isGridEditMode, setIsGridEditMode] = useState(false)
  const [isSpaceTitleEditing, setIsSpaceTitleEditing] = useState(false)
  const [spaceTitleDraft, setSpaceTitleDraft] = useState('')
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isReleaseChangelogOpen, setIsReleaseChangelogOpen] = useState(
    () => false,
  )
  const [requestedSettingsSection, setRequestedSettingsSection] = useState<SettingsSection | null>(null)
  const [appSettings, setAppSettings] = useState<AppSettings>(
    () => loadAppSettingsFromLocalStorage() ?? DEFAULT_APP_SETTINGS,
  )
  const [backupSettingsReady, setBackupSettingsReady] = useState(false)
  const [draftAppSettings, setDraftAppSettings] = useState<AppSettings>(
    () => loadAppSettingsFromLocalStorage() ?? DEFAULT_APP_SETTINGS,
  )
  const [isReducedMotion, setIsReducedMotion] = useState(false)
  const [decodedIcons, setDecodedIcons] = useState<Set<string>>(() => new Set())
  const [highlightedFolderId, setHighlightedFolderId] = useState<string | null>(null)
  const [exitingTileIds, setExitingTileIds] = useState<Set<string>>(() => new Set())
  const [pendingICloudDriveUpdate, setPendingICloudDriveUpdate] = useState<ICloudDriveUpdate | null>(null)
  const [iCloudDriveState, setICloudDriveState] = useState<ICloudDriveState>('inactive')
  const settingsSaveTimeoutRef = useRef<number | null>(null)
  const createdFolderHighlightTimeoutRef = useRef<number | null>(null)
  const settingsSaveJobIdRef = useRef(0)
  const didCheckICloudDriveOnLaunchRef = useRef(false)
  const didStartICloudDriveAutoPushRef = useRef(false)
  const suppressICloudDrivePushUntilRef = useRef(0)
  const draftSettingsRef = useRef<AppSettings>(appSettings)
  const isAppSettingsLoadedRef = useRef(false)
  const backupFailureNotifiedRef = useRef(false)
  const spaceTitleInputRef = useRef<HTMLInputElement | null>(null)
  const editModeButtonRef = useRef<HTMLButtonElement | null>(null)
  const previousEditButtonWidthRef = useRef<number | null>(null)
  const editButtonWidthRafRef = useRef<number | null>(null)
  const exitingTileTimeoutsRef = useRef(new Map<string, number>())
  const dragStateRef = useRef<{
    pointerId: number | null
    startX: number
    startY: number
    lastX: number
    lastTime: number
    prevX: number
    prevTime: number
    isHorizontal: boolean | null
    startedOnTile: boolean
  }>({
    pointerId: null,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastTime: 0,
    prevX: 0,
    prevTime: 0,
    isHorizontal: null,
    startedOnTile: false,
  })
  const wheelSwipeRef = useRef({
    accumulatedX: 0,
    lastEventTime: 0,
    switchedInCurrentGesture: false,
  })
  const activeSpace = localSpaces[currentSpaceIndex]
  const openedFolder =
    folderModalState.folderId
      ? activeSpace.tiles.find((tile) => tile.kind === 'folder' && tile.id === folderModalState.folderId)
      : null
  const editingFolder =
    folderBuilderModal.mode === 'edit' && folderBuilderModal.folderId
      ? activeSpace.tiles.find(
          (tile): tile is FolderTileType => tile.kind === 'folder' && tile.id === folderBuilderModal.folderId,
        ) ?? null
      : null
  const previewSettings = isSettingsOpen ? draftAppSettings : appSettings
  const configuredBackground = getEffectiveBackground(previewSettings.background, activeSpace.background)
  const configuredBackgroundKey = configuredBackground.type === 'default' ? 'default' : `${configuredBackground.type}:${configuredBackground.value}`
  const [failedBackgroundKey, setFailedBackgroundKey] = useState<string | null>(null)
  const background = failedBackgroundKey === configuredBackgroundKey ? FALLBACK_BACKGROUND : configuredBackground
  const browserThemeColorRef = useRef<RgbColor>(WALLPAPER_ACCENT_FALLBACK)
  const backgroundLoadKey = background.type === 'default' ? 'default' : `${background.type}:${background.value}`
  const [readyBackgroundKey, setReadyBackgroundKey] = useState<string | null>(null)
  const isBackgroundVisualReady = background.type === 'default' || readyBackgroundKey === backgroundLoadKey
  // Contextual menus are small, local surfaces. They do not add a full-viewport
  // backdrop, so the wallpaper must retain its configured blur behind them.
  const isViewportModalOpen =
    externalModalOpen ||
    isSettingsOpen ||
    isReleaseChangelogOpen ||
    urlModal.isOpen ||
    isBackgroundModalOpen ||
    isDeleteSpaceModalOpen ||
    isCreateSpaceModalOpen ||
    folderBuilderModal.isOpen ||
    isEditSpacesModalOpen ||
    Boolean(deleteTarget) ||
    Boolean(folderDeleteTarget)
  // Menus still count as an overlay for gesture and animation guards below,
  // but deliberately do not participate in the wallpaper-blur workaround.
  const isAnyOverlayOpen =
    isViewportModalOpen ||
    folderModalState.isOpen ||
    Boolean(spaceMenu) ||
    Boolean(urlMenu) ||
    Boolean(folderMenu)

  useEffect(() => {
    const root = document.documentElement
    const selectedTheme = previewSettings.appearanceTheme
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')

    const applyTheme = () => {
      const resolvedTheme = selectedTheme === 'system' ? (mediaQuery.matches ? 'dark' : 'light') : selectedTheme
      root.dataset.appearanceTheme = selectedTheme
      root.dataset.theme = resolvedTheme
    }

    applyTheme()
    mediaQuery.addEventListener('change', applyTheme)
    return () => mediaQuery.removeEventListener('change', applyTheme)
  }, [previewSettings.appearanceTheme])

  useEffect(() => {
    if (!settingsOpenRequest) {
      return
    }

    setRequestedSettingsSection(settingsOpenRequest.section)
    setDraftAppSettings(appSettings)
    setIsSettingsOpen(true)
  }, [settingsOpenRequest])

  useEffect(() => {
    const root = document.documentElement
    const isDefaultBackground = background.type === 'default'

    if (!ADAPTIVE_WALLPAPER_ACCENT) {
      root.style.setProperty('--wallpaper-accent-rgb', NEUTRAL_ACCENT_RGB)
      root.style.setProperty('--slider-accent-rgb', NEUTRAL_SLIDER_RGB)
      if (isDefaultBackground) {
        browserThemeColorRef.current = STATIC_WALLPAPER_BROWSER_TINT
        updateBrowserThemeColor(STATIC_WALLPAPER_BROWSER_TINT)
      }
      return
    }

    let isCancelled = false
    root.style.setProperty('--wallpaper-accent-rgb', NEUTRAL_ACCENT_RGB)
    root.style.setProperty('--slider-accent-rgb', NEUTRAL_SLIDER_RGB)
    // Keep the current Safari tint while a custom image is being sampled;
    // applying the fallback here causes a visible gray flash on space changes.
    if (isDefaultBackground) {
      updateBrowserThemeColor(STATIC_WALLPAPER_BROWSER_TINT)
    }

    void getAdaptiveModalColors(background).then(({ accent }) => {
      if (isCancelled) {
        return
      }

      root.style.setProperty('--wallpaper-accent-rgb', formatRgbCss(accent))
      root.style.setProperty('--slider-accent-rgb', NEUTRAL_SLIDER_RGB)
      browserThemeColorRef.current = isDefaultBackground ? STATIC_WALLPAPER_BROWSER_TINT : accent
      updateBrowserThemeColor(browserThemeColorRef.current)
    })

    return () => {
      isCancelled = true
    }
  }, [background])

  useEffect(() => {
    if (!isImageBackground(background)) {
      return
    }

    let isCancelled = false
    const image = new Image()
    image.decoding = 'async'
    image.src = background.value

    const markReady = () => {
      if (!isCancelled) {
        setReadyBackgroundKey(backgroundLoadKey)
      }
    }

    if (typeof image.decode === 'function') {
      void image.decode().then(markReady).catch(() => { if (!isCancelled) setFailedBackgroundKey(backgroundLoadKey) })
    } else {
      image.onload = markReady
      image.onerror = () => { if (!isCancelled) setFailedBackgroundKey(backgroundLoadKey) }
    }

    return () => {
      isCancelled = true
    }
  }, [background, backgroundLoadKey])

  function prepareForSpaceSwitch() {
    setSpaceMenu(null)
    setIsGridEditMode(false)
    setIsSpaceTitleEditing(false)
  }

  useEffect(() => {
    setSpaceTitleDraft(activeSpace.title)
  }, [activeSpace.id, activeSpace.title])

  useEffect(() => {
    if (!isSpaceTitleEditing) {
      return
    }

    spaceTitleInputRef.current?.focus()
    spaceTitleInputRef.current?.select()
  }, [isSpaceTitleEditing])

  useLayoutEffect(() => {
    const editButtonElement = editModeButtonRef.current

    if (!editButtonElement) {
      return
    }
    const buttonElement = editButtonElement

    const nextButtonWidth = editButtonElement.getBoundingClientRect().width
    const previousButtonWidth = previousEditButtonWidthRef.current ?? nextButtonWidth
    previousEditButtonWidthRef.current = nextButtonWidth

    if (isReducedMotion || Math.abs(nextButtonWidth - previousButtonWidth) < 0.5) {
      buttonElement.style.transition = ''
      buttonElement.style.width = ''
      return
    }

    if (editButtonWidthRafRef.current !== null) {
      window.cancelAnimationFrame(editButtonWidthRafRef.current)
      editButtonWidthRafRef.current = null
    }

    buttonElement.style.transition = 'none'
    buttonElement.style.width = `${previousButtonWidth}px`
    void buttonElement.offsetWidth

    editButtonWidthRafRef.current = window.requestAnimationFrame(() => {
      buttonElement.style.transition = 'width 420ms cubic-bezier(0.22, 1, 0.36, 1)'
      buttonElement.style.width = `${nextButtonWidth}px`
      editButtonWidthRafRef.current = null
    })

    function handleTransitionEnd(event: TransitionEvent) {
      if (event.propertyName !== 'width') {
        return
      }

      buttonElement.style.transition = ''
      buttonElement.style.width = ''
      buttonElement.removeEventListener('transitionend', handleTransitionEnd)
    }

    buttonElement.addEventListener('transitionend', handleTransitionEnd)

    return () => {
      buttonElement.removeEventListener('transitionend', handleTransitionEnd)
      if (editButtonWidthRafRef.current !== null) {
        window.cancelAnimationFrame(editButtonWidthRafRef.current)
        editButtonWidthRafRef.current = null
      }
    }
  }, [isReducedMotion, isSpaceTitleEditing])

  function switchToSpaceByIndex(nextIndex: number) {
    if (isAnyOverlayOpen) {
      return
    }

    if (nextIndex < 0 || nextIndex >= localSpaces.length) {
      return
    }

    const nextSpaceId = localSpaces[nextIndex]?.id

    if (!nextSpaceId) {
      return
    }

    prepareForSpaceSwitch()
    closeFolderModal()
    setActiveSpaceId(nextSpaceId)
  }

  function toggleSpaceTitleEditMode() {
    if (isSpaceTitleEditing) {
      const nextTitle = spaceTitleDraft.trim()
      if (nextTitle.length > 0 && nextTitle !== activeSpace.title) {
        setSpaces((currentSpaces) =>
          currentSpaces.map((space) =>
            space.id === activeSpace.id
              ? {
                  ...space,
                  title: nextTitle,
                }
              : space,
          ),
        )
      }
      setIsGridEditMode(false)
      setIsSpaceTitleEditing(false)
      return
    }

    setSpaceTitleDraft(activeSpace.title)
    setIsGridEditMode(true)
    setIsSpaceTitleEditing(true)
  }

  function openSettingsPanel(section: SettingsSection | null = null) {
    setRequestedSettingsSection(section)
    setDraftAppSettings(appSettings)
    setIsSettingsOpen(true)
  }

  function closeSettingsPanel() {
    setRequestedSettingsSection(null)
    setDraftAppSettings(appSettings)
    setIsSettingsOpen(false)
  }

  function handleDraftSettingsChange(updater: (current: AppSettings) => AppSettings) {
    const nextSettings = sanitizeAppSettings(updater(draftSettingsRef.current))

    draftSettingsRef.current = nextSettings
    setDraftAppSettings(nextSettings)
    setAppSettings(nextSettings)
    saveAppSettingsToLocalStorage(nextSettings)

    if (settingsSaveTimeoutRef.current !== null) {
      window.clearTimeout(settingsSaveTimeoutRef.current)
      settingsSaveTimeoutRef.current = null
    }

    const jobId = settingsSaveJobIdRef.current + 1
    settingsSaveJobIdRef.current = jobId

    settingsSaveTimeoutRef.current = window.setTimeout(() => {
      const settingsToSave = nextSettings

      void saveAppSettings(settingsToSave)
        .then((savedSettings) => {
          if (settingsSaveJobIdRef.current !== jobId) {
            return
          }

          const mergedSettings = mergeSettingsSyncMeta(savedSettings, settingsToSave)
          setAppSettings(mergedSettings)
          setDraftAppSettings(mergedSettings)
          saveAppSettingsToLocalStorage(mergedSettings)
        })
        .catch(() => {
          if (settingsSaveJobIdRef.current !== jobId) {
            return
          }

          showToast('warning', 'Не удалось сохранить настройки')
        })
    }, 260)
  }

  function handleSearchEngineChange(searchEngine: AppSettings['searchEngine']) {
    handleDraftSettingsChange((current) => ({ ...current, searchEngine }))
  }

  function switchSpaceByOffset(offset: -1 | 1) {
    if (isAnyOverlayOpen) {
      return
    }

    if (localSpaces.length <= 1) {
      return
    }

    const nextIndex = Math.min(localSpaces.length - 1, Math.max(0, currentSpaceIndex + offset))
    if (nextIndex === currentSpaceIndex) {
      return
    }
    switchToSpaceByIndex(nextIndex)
  }

  useEffect(() => {
    function closeMenus() {
      setSpaceMenu(null)
      setUrlMenu(null)
      setFolderMenu(null)
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closeMenus()
        return
      }

      const target = event.target as HTMLElement | null
      const isTypingField =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        Boolean(target?.isContentEditable)

      if (isTypingField) {
        return
      }

      if (isSettingsOpen && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        return
      }

      if (event.key === 'ArrowLeft') {
        switchSpaceByOffset(-1)
        return
      }

      if (event.key === 'ArrowRight') {
        switchSpaceByOffset(1)
      }
    }

    document.addEventListener('click', closeMenus)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('click', closeMenus)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isSettingsOpen, switchSpaceByOffset])

  useEffect(() => {
    const localSettings = loadAppSettingsFromLocalStorage()

    if (localSettings) {
      setAppSettings(localSettings)
      setDraftAppSettings(localSettings)
    }

    void (async () => {
      try {
        const loadedSettings = mergeSettingsSyncMeta(await loadAppSettings(), localSettings)
        setAppSettings(loadedSettings)
        setDraftAppSettings(loadedSettings)
        saveAppSettingsToLocalStorage(loadedSettings)
        setBackupSettingsReady(true)
      } catch {
        const fallbackSettings = localSettings ?? DEFAULT_APP_SETTINGS
        setAppSettings(fallbackSettings)
        setDraftAppSettings(fallbackSettings)
        showToast('warning', 'Не удалось загрузить настройки')
      } finally {
        isAppSettingsLoadedRef.current = true
      }
    })()
  }, [])

  useEffect(() => {
    if (import.meta.env.DEV || !areSpacesHydrated || !backupSettingsReady || !localSpaces.some((space) => space.tiles.length > 0)) return
    let cancelled = false
    let inFlight = false
    const backup = async () => {
      if (inFlight) return
      inFlight = true
      try {
        await createAutomaticBackup({
          spaces: toLauneyExportSpaces(localSpaces),
          activeSpaceId: localSpaces[currentSpaceIndex]?.id ?? localSpaces[0].id,
          settings: appSettings,
        })
        if (!cancelled) backupFailureNotifiedRef.current = false
      } catch {
        if (!cancelled && !backupFailureNotifiedRef.current) {
          backupFailureNotifiedRef.current = true
          showToast('warning', 'Не удалось создать резервную копию. Проверьте свободное место и файлы иконок и обоев.')
        }
      } finally { inFlight = false }
    }
    const initial = window.setTimeout(() => { void backup() }, 30_000)
    const interval = window.setInterval(() => { void backup() }, 5 * 60_000)
    return () => { cancelled = true; window.clearTimeout(initial); window.clearInterval(interval) }
  }, [areSpacesHydrated, backupSettingsReady, localSpaces, currentSpaceIndex, appSettings])

  useEffect(() => {
    if (!isAppSettingsLoadedRef.current) {
      return
    }

    saveAppSettingsToLocalStorage(appSettings)
  }, [appSettings])

  useEffect(() => {
    draftSettingsRef.current = draftAppSettings
  }, [draftAppSettings])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setIsReducedMotion(mediaQuery.matches)
    update()
    mediaQuery.addEventListener('change', update)
    return () => mediaQuery.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    return () => {
      exitingTileTimeoutsRef.current.forEach((timeoutId) => window.clearTimeout(timeoutId))
      exitingTileTimeoutsRef.current.clear()
    }
  }, [])

  useEffect(() => {
    if (!toast) {
      return
    }

    const timer = window.setTimeout(() => setToast(null), 5_000)

    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(
    () => () => {
      if (settingsSaveTimeoutRef.current !== null) {
        window.clearTimeout(settingsSaveTimeoutRef.current)
      }
      if (createdFolderHighlightTimeoutRef.current !== null) {
        window.clearTimeout(createdFolderHighlightTimeoutRef.current)
      }
    },
    [],
  )

  useEffect(() => {
    if (!import.meta.env.DEV) {
      return
    }

    window.__launeyCacheRemoteIcons = async () => {
      const remoteIcons = collectRemoteIcons(localSpaces)
      let successCount = 0
      let errorCount = 0

      if (remoteIcons.length === 0) {
        console.log('[icon-cache] remote icons found: 0')
        console.log('[icon-cache] cached: 0')
        console.log('[icon-cache] errors: 0')
        return { found: 0, cached: 0, errors: 0 }
      }

      const cacheMap = new Map<string, string>()

      for (const iconUrl of remoteIcons) {
        try {
          if (!cacheMap.has(iconUrl)) {
            cacheMap.set(iconUrl, await cacheRemoteIcon(iconUrl))
          }
          successCount += 1
        } catch {
          errorCount += 1
        }
      }

      setSpaces((currentSpaces) => replaceRemoteIcons(currentSpaces, cacheMap))

      console.log(`[icon-cache] remote icons found: ${remoteIcons.length}`)
      console.log(`[icon-cache] cached: ${successCount}`)
      console.log(`[icon-cache] errors: ${errorCount}`)

      return { found: remoteIcons.length, cached: successCount, errors: errorCount }
    }

    return () => {
      delete window.__launeyCacheRemoteIcons
    }
  }, [localSpaces, setSpaces])

  useEffect(() => {
    const iconPaths = [...collectLocalIconPaths(localSpaces)]

    if (iconPaths.length === 0) {
      return
    }

    const pendingIcons = iconPaths.filter((iconPath) => !decodedIcons.has(iconPath))

    if (pendingIcons.length === 0) {
      return
    }

    let isCancelled = false

    void (async () => {
      for (const iconPath of pendingIcons) {
        if (isCancelled) {
          return
        }

        const image = new Image()
        image.src = iconPath

        try {
          if (typeof image.decode === 'function') {
            await image.decode()
          } else {
            await new Promise<void>((resolvePromise, reject) => {
              image.onload = () => resolvePromise()
              image.onerror = () => reject(new Error('image-load-failed'))
            })
          }

          if (import.meta.env.DEV) {
            console.log('[icon] preload done', iconPath)
          }

          setDecodedIcons((current) => {
            if (current.has(iconPath)) {
              return current
            }

            const next = new Set(current)
            next.add(iconPath)
            return next
          })
        } catch {
          // ignore preload failures, runtime img load can still succeed later
        }
      }
    })()

    return () => {
      isCancelled = true
    }
  }, [decodedIcons, localSpaces])

  async function handleSaveUrl(payload: AddUrlPayload) {
    const currentTile = urlModal.tile
    const previousIcon = currentTile?.icon
    let nextIcon = payload.icon

    try {
      if (payload.iconFile) {
        nextIcon = await uploadIcon(payload.iconFile)
      }
      if (
        !payload.iconFile &&
        (payload.iconSource === 'appstore' || payload.iconSource === 'site' || payload.iconSource === 'generated') &&
        typeof nextIcon === 'string' &&
        (/^https?:\/\//i.test(nextIcon) || nextIcon.startsWith('data:image/'))
      ) {
        nextIcon = await cacheRemoteIcon(nextIcon)
        await preloadLocalIcon(nextIcon)
      }
    } catch {
      showToast('error', 'Не удалось загрузить иконку')
      throw new Error('icon-upload-failed')
    }

    setSpaces((currentSpaces) =>
      currentSpaces.map((space, index) => {
        if (index !== currentSpaceIndex) {
          return space
        }

        const folderId = urlModal.mode === 'edit' ? urlModal.folderId : undefined

        return {
          ...space,
          tiles: getUpdatedTiles(space.tiles, payload, nextIcon, currentTile, folderId),
        }
      }),
    )

    if (payload.iconFile && isLocalUserIconPath(previousIcon) && previousIcon !== nextIcon) {
      try {
        await deleteIcon(previousIcon)
      } catch {
        showToast('warning', 'Новая иконка сохранена, но старый файл удалить не удалось')
      }
    }

    closeUrlModal()
  }

  async function handleDeleteUrl() {
    if (!deleteTarget) {
      return
    }

    const currentDeleteTarget = deleteTarget
    setDeleteTarget(null)
    if (currentDeleteTarget.folderId && openedFolder?.kind === 'folder' && openedFolder.items.length === 1) closeFolderModal()
    startTileExit(currentDeleteTarget.tile.id, async () => {
      if (currentDeleteTarget.folderId) {
        const sourceSpaceId = activeSpace.id
        setSpaces((currentSpaces) => {
          const source = currentSpaces.find((space) => space.id === sourceSpaceId)
          const folderIndex = source?.tiles.findIndex((tile) => tile.kind === 'folder' && tile.id === currentDeleteTarget.folderId) ?? -1
          const folder = source?.tiles[folderIndex]
          if (!folder || folder.kind !== 'folder') return currentSpaces
          const item = folder.items.find((entry) => entry.id === currentDeleteTarget.tile.id)
          if (!item) return currentSpaces
          const remaining = folder.items.filter((entry) => entry.id !== item.id)
          const updated = currentSpaces.map((space) => space.id !== sourceSpaceId ? space : {
            ...space,
            tiles: space.tiles.flatMap((tile) => tile.id !== folder.id || tile.kind !== 'folder' ? [tile] : remaining.length ? [{ ...tile, items: remaining, icon: remaining[0].icon, accent: remaining[0].accent }] : []),
          })
          return restoreFolderItems(updated, [item], sourceSpaceId, remaining.length ? folderIndex + 1 : folderIndex)
        })
        return
      }
      const iconToDelete = currentDeleteTarget.tile.icon

      setSpaces((currentSpaces) =>
        currentSpaces.map((space, index) =>
          index === currentSpaceIndex
            ? {
                ...space,
                tiles: currentDeleteTarget.folderId
                  ? space.tiles.map((tile) =>
                      tile.kind === 'folder' && tile.id === currentDeleteTarget.folderId
                        ? {
                            ...tile,
                            items: tile.items.filter((item) => item.id !== currentDeleteTarget.tile.id),
                          }
                        : tile,
                    )
                  : space.tiles.filter((tile) => tile.id !== currentDeleteTarget.tile.id),
              }
            : space,
        ),
      )

      if (!isLocalUserIconPath(iconToDelete)) {
        return
      }

      try {
        await deleteIcon(iconToDelete)
      } catch {
        showToast('warning', 'URL удалён, но файл иконки удалить не удалось')
      }
    })
  }

  function openAddUrlModal() {
    setSpaceMenu(null)
    setUrlModal({ isOpen: true, mode: 'add' })
  }

  function openEditUrlModal(tile: UrlTile) {
    setUrlMenu(null)
    setUrlModal({ isOpen: true, mode: 'edit', tile, folderId: urlMenu?.folderId })
  }

  function closeUrlModal() {
    setUrlModal({ isOpen: false, mode: 'add', folderId: undefined })
  }

  function handleSpaceAreaContextMenu(event: ReactMouseEvent<HTMLElement>) {
    event.preventDefault()
    setUrlMenu(null)
    setFolderMenu(null)
    setSpaceMenu({ x: event.clientX, y: event.clientY, source: 'grid' })
  }

  function openFolderModal(folderId: string, rect: DOMRect) {
    setIsFolderModalEditMode(false)
    setFolderModalState({
      folderId,
      isOpen: true,
      sourceRect: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      },
    })
  }

  function closeFolderModal() {
    setIsFolderModalEditMode(false)
    setSpaceMenu(null)
    setUrlMenu(null)
    setFolderMenu(null)
    setFolderModalState((currentState) => ({
      ...currentState,
      isOpen: false,
      sourceRect: (() => {
        const tile = Array.from(document.querySelectorAll<HTMLElement>('.folder-tile[data-folder-id]')).find((node) => node.dataset.folderId === currentState.folderId)
        const rect = tile?.querySelector<HTMLElement>('.folder-preview')?.getBoundingClientRect()
        return rect ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height } : currentState.sourceRect
      })(),
    }))
  }

  function handleFolderModalExitComplete() {
    setFolderModalState((currentState) =>
      currentState.isOpen
        ? currentState
        : { folderId: null, isOpen: false, sourceRect: null },
    )
  }

  function handleUrlContextMenu(tile: UrlTile, x: number, y: number, folderId?: string) {
    setSpaceMenu(null)
    setFolderMenu(null)
    setUrlMenu({ tile, x, y, folderId })
  }

  function handleFolderContextMenu(tile: FolderTileType, x: number, y: number) {
    setSpaceMenu(null)
    setUrlMenu(null)
    setFolderMenu({ tile, x, y })
  }

  function openDeleteFolderModal() {
    if (!folderMenu) {
      return
    }

    setFolderDeleteTarget(folderMenu.tile)
    setFolderMenu(null)
  }

  function openDeleteSpaceModal() {
    setSpaceMenu(null)
    setIsDeleteSpaceModalOpen(true)
  }

  function openWhatsNewModal() {
    setSpaceMenu(null)
    onOpenWhatsNew?.()
  }

  function closeReleaseChangelog() {
    window.localStorage.setItem(SEEN_RELEASE_CHANGELOG_VERSION_KEY, APP_VERSION)
    setIsReleaseChangelogOpen(false)
  }

  function openCreateSpaceModal() {
    setIsCreateSpaceModalOpen(true)
  }

  function openCreateFolderModal() {
    setSpaceMenu(null)
    setFolderBuilderModal({
      isOpen: true,
      mode: 'create',
      folderId: null,
    })
  }

  function openEditFolderModal() {
    const targetFolder = folderMenu?.tile ?? (openedFolder && openedFolder.kind === 'folder' ? openedFolder : null)

    if (!targetFolder) {
      return
    }

    setFolderMenu(null)

    if (folderModalState.isOpen && folderModalState.folderId === targetFolder.id) {
      setIsFolderModalEditMode(true)
      return
    }

    setFolderBuilderModal({
      isOpen: true,
      mode: 'edit',
      folderId: targetFolder.id,
    })
  }

  function openAddToFolderModal() {
    const targetFolder = folderMenu?.tile
    if (!targetFolder) return
    setFolderMenu(null)
    setIsFolderHiddenForBuilder(true)
    setFolderBuilderModal({ isOpen: true, mode: 'edit', folderId: targetFolder.id })
  }

  function openEditSpacesModal() {
    setIsEditSpacesModalOpen(true)
  }

  function handleCreateSpace(title: string) {
    const nextId = `space-${Date.now()}`
    setSpaces((currentSpaces) => [
      ...currentSpaces,
      {
        id: nextId,
        title,
        tiles: [],
      },
    ])
    setIsCreateSpaceModalOpen(false)
    setActiveSpaceId(nextId)
  }

  function handleCreateFolder(payload: { title: string; selectedTiles: FolderSelectionRef[] }) {
    const selectedBySpace = new Map<string, Set<string>>()

    for (const entry of payload.selectedTiles) {
      if (entry.source !== 'space') {
        continue
      }

      const existing = selectedBySpace.get(entry.spaceId) ?? new Set<string>()
      existing.add(entry.tileId)
      selectedBySpace.set(entry.spaceId, existing)
    }

    const activeSelectedIds = selectedBySpace.get(activeSpace.id) ?? new Set<string>()
    const firstActiveSelectedIndex = activeSpace.tiles.findIndex(
      (tile) => tile.kind === 'url' && activeSelectedIds.has(tile.id),
    )
    const createdFolderId = `folder-${Date.now()}`

    const selectedItems = localSpaces.flatMap((space) =>
      space.tiles.flatMap((tile, tileIndex) =>
        tile.kind === 'url' && Boolean(selectedBySpace.get(space.id)?.has(tile.id))
          ? [rememberFolderOrigin(tile, space.id, tileIndex)]
          : [],
      ),
    )

    if (selectedItems.length === 0) {
      return
    }

    const folderTile: FolderTileType = {
      id: createdFolderId,
      kind: 'folder',
      title: payload.title.trim() || 'Новая папка',
      items: selectedItems,
      accent: selectedItems[0]?.accent ?? 'rgba(255, 255, 255, 0.24)',
      icon: selectedItems[0]?.icon ?? '',
    }

    setSpaces((currentSpaces) =>
      currentSpaces.map((space) => {
        const selectedIds = selectedBySpace.get(space.id)
        const filteredTiles = space.tiles.filter(
          (tile) => !(tile.kind === 'url' && selectedIds?.has(tile.id)),
        )

        if (space.id !== activeSpace.id) {
          return {
            ...space,
            tiles: filteredTiles,
          }
        }

        const insertIndex = firstActiveSelectedIndex >= 0 ? firstActiveSelectedIndex : filteredTiles.length
        const nextTiles = [...filteredTiles]
        nextTiles.splice(insertIndex, 0, folderTile)

        return {
          ...space,
          tiles: nextTiles,
        }
      }),
    )

    setHighlightedFolderId(createdFolderId)
    setFolderBuilderModal({
      isOpen: false,
      mode: 'create',
      folderId: null,
    })
    if (createdFolderHighlightTimeoutRef.current !== null) {
      window.clearTimeout(createdFolderHighlightTimeoutRef.current)
    }
    createdFolderHighlightTimeoutRef.current = window.setTimeout(
      () => setHighlightedFolderId((current) => (current === createdFolderId ? null : current)),
      700,
    )
  }

  function handleSaveEditedFolder(payload: { title: string; selectedTiles: FolderSelectionRef[] }) {
    if (!editingFolder) {
      return
    }

    const selectedBySpace = new Map<string, Set<string>>()
    const selectedFolderIds = new Set<string>()

    for (const entry of payload.selectedTiles) {
      if (entry.source === 'folder') {
        selectedFolderIds.add(entry.tileId)
        continue
      }

      const existing = selectedBySpace.get(entry.spaceId) ?? new Set<string>()
      existing.add(entry.tileId)
      selectedBySpace.set(entry.spaceId, existing)
    }

    const keptFolderItems = editingFolder.items
      .filter((item) => selectedFolderIds.has(item.id))
    const releasedFolderItems = editingFolder.items
      .filter((item) => !selectedFolderIds.has(item.id))
    const addedItems = localSpaces.flatMap((space) =>
      space.tiles.flatMap((tile, tileIndex) =>
        tile.kind === 'url' && Boolean(selectedBySpace.get(space.id)?.has(tile.id))
          ? [rememberFolderOrigin(tile, space.id, tileIndex)]
          : [],
      ),
    )
    const nextFolderItems = [...keptFolderItems, ...addedItems]

    if (nextFolderItems.length === 0) {
      return
    }

    setSpaces((currentSpaces) => {
      let fallbackIndex: number | undefined
      const updated = currentSpaces.map((space) => {
        const selectedIds = selectedBySpace.get(space.id)
        const filteredTiles = space.tiles.filter(
          (tile) => !(tile.kind === 'url' && selectedIds?.has(tile.id)),
        )

        if (space.id !== activeSpace.id) {
          return {
            ...space,
            tiles: filteredTiles,
          }
        }

        const folderIndex = filteredTiles.findIndex(
          (tile) => tile.kind === 'folder' && tile.id === editingFolder.id,
        )
        const nextTiles = filteredTiles.map((tile) =>
          tile.kind === 'folder' && tile.id === editingFolder.id
            ? {
                ...tile,
                title: payload.title.trim() || 'Новая папка',
                items: nextFolderItems,
                accent: nextFolderItems[0]?.accent ?? tile.accent,
                icon: nextFolderItems[0]?.icon ?? tile.icon,
              }
            : tile,
        )

        fallbackIndex = folderIndex >= 0 ? folderIndex + 1 : nextTiles.length

        return {
          ...space,
          tiles: nextTiles,
        }
      })
      return restoreFolderItems(updated, releasedFolderItems, activeSpace.id, fallbackIndex)
    })

    setFolderBuilderModal({
      isOpen: false,
      mode: 'create',
      folderId: null,
    })
    setFolderMenu(null)
  }

  function handleSubmitFolder(payload: { title: string; selectedTiles: FolderSelectionRef[] }) {
    if (folderBuilderModal.mode === 'edit') {
      handleSaveEditedFolder(payload)
      return
    }

    handleCreateFolder(payload)
  }

  function handleSaveSpacesOrder(nextSpaces: Space[]) {
    const currentActiveSpaceId = activeSpace.id
    const hasActiveSpace = nextSpaces.some((space) => space.id === currentActiveSpaceId)
    const nextActiveSpaceId = hasActiveSpace ? currentActiveSpaceId : nextSpaces[0]?.id

    setSpaces(nextSpaces)
    setIsEditSpacesModalOpen(false)

    if (nextActiveSpaceId) {
      setActiveSpaceId(nextActiveSpaceId)
    }
  }

  async function handleDeleteSpace() {
    if (localSpaces.length <= 1) {
      setIsDeleteSpaceModalOpen(false)
      return
    }

    const spaceToDelete = activeSpace
    const nextSpaceIndex =
      currentSpaceIndex > 0 ? currentSpaceIndex - 1 : Math.min(1, localSpaces.length - 1)
    const nextSpaceId = localSpaces[nextSpaceIndex]?.id

    setSpaces((currentSpaces) => currentSpaces.filter((space) => space.id !== spaceToDelete.id))
    setIsDeleteSpaceModalOpen(false)

    if (nextSpaceId) {
      setActiveSpaceId(nextSpaceId)
    }

    const iconsToDelete = collectLocalIcons(spaceToDelete)

    if (iconsToDelete.length === 0) {
      return
    }

    const results = await Promise.allSettled(iconsToDelete.map((iconPath) => deleteIcon(iconPath)))

    if (results.some((result) => result.status === 'rejected')) {
      showToast('warning', 'Пространство удалено, но часть файлов иконок удалить не удалось')
    }
  }

  async function handleDeleteFolder() {
    if (!folderDeleteTarget) {
      return
    }

    const currentFolderDeleteTarget = folderDeleteTarget
    setFolderDeleteTarget(null)

    if (folderModalState.folderId === currentFolderDeleteTarget.id) {
      closeFolderModal()
    }

    startTileExit(currentFolderDeleteTarget.id, async () => {
      const sourceSpaceId = activeSpace.id
      setSpaces((currentSpaces) => {
        const source = currentSpaces.find((space) => space.id === sourceSpaceId)
        const folderIndex = source?.tiles.findIndex((tile) => tile.kind === 'folder' && tile.id === currentFolderDeleteTarget.id) ?? -1
        const folder = source?.tiles[folderIndex]
        if (!folder || folder.kind !== 'folder') return currentSpaces
        const updated = currentSpaces.map((space) => space.id === sourceSpaceId
          ? { ...space, tiles: space.tiles.filter((tile) => tile.id !== folder.id) }
          : space)
        return restoreFolderItems(updated, folder.items, sourceSpaceId, folderIndex)
      })
    })
  }

  function handleMoveUrlToSpace(spaceId: string) {
    if (!urlMenu) {
      return
    }

    const sourceSpaceId = activeSpace.id
    const sourceFolderId = urlMenu.folderId

    if (!sourceFolderId && sourceSpaceId === spaceId) {
      setUrlMenu(null)
      return
    }

    const activeOpenedFolder =
      openedFolder && openedFolder.kind === 'folder' ? openedFolder : null
    const shouldCloseFolder =
      Boolean(
        sourceFolderId &&
          activeOpenedFolder &&
          activeOpenedFolder.id === sourceFolderId &&
          activeOpenedFolder.items.length === 1,
      )
    const movedTile = stripRestoreOrigin(urlMenu.tile)

    if (shouldCloseFolder) {
      closeFolderModal()
    }

    setUrlMenu(null)
    startTileExit(urlMenu.tile.id, () => {
      setSpaces((currentSpaces) =>
        currentSpaces.map((space) => {
          if (space.id === sourceSpaceId) {
            const nextTiles = [...space.tiles]
            let folderIndex = -1

            if (sourceFolderId) {
              folderIndex = nextTiles.findIndex(
                (tile) => tile.kind === 'folder' && tile.id === sourceFolderId,
              )

              if (folderIndex >= 0) {
                const folderTile = nextTiles[folderIndex]

                if (folderTile?.kind === 'folder') {
                  const nextItems = folderTile.items.filter((item) => item.id !== urlMenu.tile.id)

                  if (nextItems.length === 0) {
                    nextTiles.splice(folderIndex, 1)
                  } else {
                    nextTiles[folderIndex] = {
                      ...folderTile,
                      items: nextItems,
                      accent: nextItems[0]?.accent ?? folderTile.accent,
                      icon: nextItems[0]?.icon ?? folderTile.icon,
                    }
                  }
                }
              }
            } else {
              const tileIndex = nextTiles.findIndex((tile) => tile.kind === 'url' && tile.id === urlMenu.tile.id)
              if (tileIndex >= 0) {
                nextTiles.splice(tileIndex, 1)
              }
            }

            if (spaceId === sourceSpaceId) {
              const insertIndex = folderIndex >= 0 ? Math.min(folderIndex + 1, nextTiles.length) : nextTiles.length
              nextTiles.splice(insertIndex, 0, movedTile)
            }

            return {
              ...space,
              tiles: nextTiles,
            }
          }

          if (space.id !== spaceId) {
            return space
          }

          return {
            ...space,
            tiles: [...space.tiles, movedTile],
          }
        }),
      )
    })
  }

  function handleMoveFolderToSpace(spaceId: string) {
    if (!folderMenu) {
      return
    }

    const sourceSpaceId = activeSpace.id
    if (spaceId === sourceSpaceId) {
      setFolderMenu(null)
      return
    }

    const movedFolder = folderMenu.tile

    if (folderModalState.folderId === movedFolder.id) {
      closeFolderModal()
    }

    setFolderMenu(null)
    startTileExit(movedFolder.id, () => {
      setSpaces((currentSpaces) =>
        currentSpaces.map((space) => {
          if (space.id === sourceSpaceId) {
            return {
              ...space,
              tiles: space.tiles.filter((tile) => tile.id !== movedFolder.id),
            }
          }

          if (space.id !== spaceId) {
            return space
          }

          return {
            ...space,
            tiles: [...space.tiles, movedFolder],
          }
        }),
      )
    })
  }

  function startTileExit(tileId: string, onComplete: () => void | Promise<void>) {
    if (exitingTileTimeoutsRef.current.has(tileId)) {
      return
    }

    const durationMs = isReducedMotion ? 120 : 360

    setExitingTileIds((current) => {
      const next = new Set(current)
      next.add(tileId)
      return next
    })

    const timeoutId = window.setTimeout(() => {
      exitingTileTimeoutsRef.current.delete(tileId)
      setExitingTileIds((current) => {
        const next = new Set(current)
        next.delete(tileId)
        return next
      })
      void onComplete()
    }, durationMs)

    exitingTileTimeoutsRef.current.set(tileId, timeoutId)
  }

  function openBackgroundModal() {
    setSpaceMenu(null)
    setIsBackgroundModalOpen(true)
  }

  function handleSaveBackground(payload: {
    background: SpaceBackground
    applyToAllSpaces: boolean
    recommendedDim?: number
  }) {
    setSpaces((currentSpaces) =>
      currentSpaces.map((space) =>
        space.background && space.background.type !== 'default'
          ? {
              ...space,
              background: { type: 'default' },
            }
          : space,
      ),
    )

    const currentSettings = isSettingsOpen ? draftSettingsRef.current : appSettings
    const nextSettings = sanitizeAppSettings({
      ...currentSettings,
      background: payload.background,
      backgroundDim: payload.recommendedDim ?? currentSettings.backgroundDim,
      // The animated blur circles belong only to Launey's built-in wallpaper.
      // Leaving them under user media needlessly keeps a costly GPU composition alive.
      dynamicBackground:
        payload.background.type === 'default' ? currentSettings.dynamicBackground : false,
    })

    setAppSettings(nextSettings)
    setDraftAppSettings(nextSettings)
    saveAppSettingsToLocalStorage(nextSettings)
    void saveAppSettings(nextSettings).catch(() => {
      showToast('warning', 'Не удалось сохранить настройки фона')
    })
    setIsBackgroundModalOpen(false)
  }

  function showToast(type: 'success' | 'warning' | 'error', text: string) {
    setToast({ id: Date.now(), type, text })
  }

  async function persistSettingsSnapshot(nextSettings: AppSettings, warningText: string) {
    setAppSettings(nextSettings)
    setDraftAppSettings(nextSettings)
    saveAppSettingsToLocalStorage(nextSettings)

    try {
      const savedSettings = mergeSettingsSyncMeta(await saveAppSettings(nextSettings), nextSettings)
      setAppSettings(savedSettings)
      setDraftAppSettings(savedSettings)
      saveAppSettingsToLocalStorage(savedSettings)
    } catch {
      showToast('warning', warningText)
    }
  }

  async function handleExportData() {
    const activeSpaceId = localSpaces[currentSpaceIndex]?.id ?? localSpaces[0]?.id ?? 'main'
    const exportedAt = new Date().toISOString()
    const { file } = await exportLauneyData({
      spaces: toLauneyExportSpaces(localSpaces),
      activeSpaceId,
      settings: appSettings,
    })

    downloadLauneyExport({
      ...file,
      exportedAt,
    })

    const nextSettings = sanitizeAppSettings({
      ...appSettings,
      syncMeta: {
        ...appSettings.syncMeta,
        lastExportAt: exportedAt,
      },
    })

    await persistSettingsSnapshot(nextSettings, 'Экспорт выполнен, но сохранить дату экспорта не удалось')
  }

  async function handleImportData(file: LauneyExportFile, iCloudVersion: string | null = null) {
    const imported = await importLauneyData(file)
    setFailedBackgroundKey(null)
    const nextSpaces = fromLauneyExportSpaces(imported.spaces)
    const importedAt = new Date().toISOString()
    const nextSettings = sanitizeAppSettings({
      ...imported.settings,
      syncMeta: {
        lastExportAt: appSettings.syncMeta.lastExportAt,
        lastImportAt: importedAt,
        iCloudEnabled: iCloudVersion ? true : imported.settings.syncMeta.iCloudEnabled,
        lastICloudSyncAt: iCloudVersion ?? imported.settings.syncMeta.lastICloudSyncAt,
      },
    })
    const nextActiveSpaceId = imported.activeSpaceId || nextSpaces[0]?.id || 'main'

    setSpaces(nextSpaces)
    setActiveSpaceId(nextActiveSpaceId)
    await persistSpaces(nextSpaces)
    persistActiveSpaceId(nextActiveSpaceId)
    setDecodedIcons(new Set())
    await persistSettingsSnapshot(nextSettings, 'Настройки импортированы, но сохранить их в файл не удалось')

    if (imported.warnings && imported.warnings.length > 0) {
      showToast('warning', 'Импорт завершён с предупреждениями')
    }

    return nextSettings
  }

  async function handleICloudSync(enabled: boolean) {
    if (!enabled) {
      await persistSettingsSnapshot(
        sanitizeAppSettings({
          ...appSettings,
          syncMeta: { ...appSettings.syncMeta, iCloudEnabled: false },
        }),
        'Не удалось сохранить настройку iCloud',
      )
      return
    }

    const selection = await selectICloudDriveFolder()
    if (!selection.enabled) return
    if (selection.updatedAt) {
      await handleICloudRestore()
      return
    }
    const activeSpaceId = localSpaces[currentSpaceIndex]?.id ?? localSpaces[0]?.id ?? 'main'
    const status = await pushLauneyDataToICloud({
      spaces: toLauneyExportSpaces(localSpaces),
      activeSpaceId,
      settings: appSettings,
    })
    const nextSettings = sanitizeAppSettings({
      ...appSettings,
      syncMeta: {
        ...appSettings.syncMeta,
        iCloudEnabled: true,
        lastICloudSyncAt: status.updatedAt ?? new Date().toISOString(),
      },
    })
    await persistSettingsSnapshot(nextSettings, 'Данные отправлены в iCloud, но настройку не удалось сохранить')
    rememberICloudDriveVersion(status.updatedAt)
  }

  async function handleICloudRestore() {
    const { file, updatedAt } = await pullLauneyDataFromICloud()
    await applyICloudDriveUpdate(file, updatedAt ?? file.exportedAt)
    setICloudDriveState('current')
  }

  async function handleICloudUpload() {
    const activeSpaceId = localSpaces[currentSpaceIndex]?.id ?? localSpaces[0]?.id ?? 'main'
    const status = await pushLauneyDataToICloud({
      spaces: toLauneyExportSpaces(localSpaces),
      activeSpaceId,
      settings: appSettings,
    })
    const nextSettings = sanitizeAppSettings({
      ...appSettings,
      syncMeta: { ...appSettings.syncMeta, iCloudEnabled: true, lastICloudSyncAt: status.updatedAt ?? new Date().toISOString() },
    })
    await persistSettingsSnapshot(nextSettings, 'Данные выгружены в iCloud, но дату синхронизации сохранить не удалось')
    rememberICloudDriveVersion(status.updatedAt)
    setICloudDriveState('current')
  }

  async function handleICloudChangeFolder() {
    // Selecting another location never imports its contents implicitly.
    // The user chooses “Загрузить” separately if that is what they want.
    await selectICloudDriveFolder()
  }

  async function applyICloudDriveUpdate(file: LauneyExportFile, version: string) {
    suppressICloudDrivePushUntilRef.current = Date.now() + 3_000
    await handleImportData(file, version)
    rememberICloudDriveVersion(version)
  }

  async function rejectICloudDriveUpdate() {
    if (!pendingICloudDriveUpdate) return
    suppressICloudDrivePushUntilRef.current = Date.now() + 1_500
    const nextSettings = sanitizeAppSettings({
      ...appSettings,
      syncMeta: {
        ...appSettings.syncMeta,
        lastICloudSyncAt: pendingICloudDriveUpdate.version,
      },
    })
    setPendingICloudDriveUpdate(null)
    await persistSettingsSnapshot(nextSettings, 'Не удалось сохранить решение по синхронизации')
    rememberICloudDriveVersion(pendingICloudDriveUpdate.version)
  }

  async function acceptICloudDriveUpdate() {
    if (!pendingICloudDriveUpdate) return
    const { file, version } = pendingICloudDriveUpdate
    setPendingICloudDriveUpdate(null)
    await applyICloudDriveUpdate(file, version)
    showToast('success', 'Изменения пространств применены')
  }

  async function refreshICloudDriveIfNeeded() {
    if (!appSettings.syncMeta.iCloudEnabled || pendingICloudDriveUpdate) return

    const { file, updatedAt } = await pullLauneyDataFromICloud()
    const remoteVersion = updatedAt ?? file.exportedAt
    const acknowledgedVersion = readAcknowledgedICloudDriveVersion() ?? appSettings.syncMeta.lastICloudSyncAt
    if (!remoteVersion || remoteVersion === acknowledgedVersion) return

    // Migration from builds that acknowledged `exportedAt` instead of the
    // file revision: the same export has already been handled, so convert the
    // stored marker silently rather than showing a false update notification.
    if (acknowledgedVersion === file.exportedAt || appSettings.syncMeta.lastICloudSyncAt === file.exportedAt) {
      rememberICloudDriveVersion(remoteVersion)
      return
    }

    setPendingICloudDriveUpdate({ file, version: remoteVersion })
    setICloudDriveState('remoteChanges')
  }

  useEffect(() => {
    if (!areSpacesHydrated || !appSettings.syncMeta.iCloudEnabled) return

    if (Date.now() < suppressICloudDrivePushUntilRef.current) {
      return
    }

    // Loading IndexedDB and settings must never overwrite the iCloud Drive
    // workspace. The first write is only scheduled after an actual local edit.
    if (!didStartICloudDriveAutoPushRef.current) {
      didStartICloudDriveAutoPushRef.current = true
      setICloudDriveState('current')
      return
    }

    setICloudDriveState('localChanges')

    const activeSpaceId = localSpaces[currentSpaceIndex]?.id ?? localSpaces[0]?.id ?? 'main'
    const timer = window.setTimeout(() => {
      void pushLauneyDataToICloud({
        spaces: toLauneyExportSpaces(localSpaces),
        activeSpaceId,
        settings: appSettings,
      }).then((status) => {
        suppressICloudDrivePushUntilRef.current = Date.now() + 1_500
        const nextSettings = sanitizeAppSettings({
          ...appSettings,
          syncMeta: {
            ...appSettings.syncMeta,
            lastICloudSyncAt: status.updatedAt ?? new Date().toISOString(),
          },
        })
        void persistSettingsSnapshot(nextSettings, 'Данные синхронизированы, но дату синхронизации сохранить не удалось')
        rememberICloudDriveVersion(status.updatedAt)
        setICloudDriveState('current')
      }).catch(() => {
        // The next local change retries the upload without interrupting the UI.
        setICloudDriveState('error')
      })
    }, 1200)

    return () => window.clearTimeout(timer)
  }, [appSettings, areSpacesHydrated, currentSpaceIndex, localSpaces])

  useEffect(() => {
    if (!appSettings.syncMeta.iCloudEnabled) setICloudDriveState('inactive')
  }, [appSettings.syncMeta.iCloudEnabled])

  useEffect(() => {
    if (!areSpacesHydrated || !appSettings.syncMeta.iCloudEnabled || didCheckICloudDriveOnLaunchRef.current) return
    didCheckICloudDriveOnLaunchRef.current = true

    void refreshICloudDriveIfNeeded()
      .catch(() => {
        // A missing remote workspace is normal on the first device.
      })
  }, [appSettings.syncMeta.iCloudEnabled, appSettings.syncMeta.lastICloudSyncAt, areSpacesHydrated, pendingICloudDriveUpdate])

  useEffect(() => {
    if (!appSettings.syncMeta.iCloudEnabled) return
    const interval = window.setInterval(() => {
      void refreshICloudDriveIfNeeded().catch(() => {
        // iCloud Drive can be briefly unavailable while macOS syncs the file.
      })
    }, 3 * 60 * 1000)
    return () => window.clearInterval(interval)
  }, [appSettings.syncMeta.iCloudEnabled, appSettings.syncMeta.lastICloudSyncAt, pendingICloudDriveUpdate])

  function getBoundedOffset(offset: number) {
    const isAtFirst = currentSpaceIndex === 0
    const isAtLast = currentSpaceIndex === localSpaces.length - 1

    if ((isAtFirst && offset > 0) || (isAtLast && offset < 0)) {
      return offset * 0.25
    }

    return offset
  }

  function resetDragState() {
    dragStateRef.current.pointerId = null
    dragStateRef.current.isHorizontal = null
    dragStateRef.current.startedOnTile = false
    setIsTrackDragging(false)
    setDragOffsetPx(0)
  }

  function handlePagerPointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (localSpaces.length <= 1 || isAnyOverlayOpen) {
      resetDragState()
      return
    }

    const target = event.target as HTMLElement | null
    const startedOnTile = Boolean(target?.closest('.tile'))
    dragStateRef.current.startedOnTile = startedOnTile

    if (startedOnTile || isTileDragging) {
      resetDragState()
      return
    }

    dragStateRef.current.pointerId = event.pointerId
    dragStateRef.current.startX = event.clientX
    dragStateRef.current.startY = event.clientY
    dragStateRef.current.lastX = event.clientX
    dragStateRef.current.prevX = event.clientX
    dragStateRef.current.lastTime = performance.now()
    dragStateRef.current.prevTime = dragStateRef.current.lastTime
    dragStateRef.current.isHorizontal = null
  }

  function handlePagerPointerMove(event: ReactPointerEvent<HTMLElement>) {
    if (isAnyOverlayOpen) {
      resetDragState()
      return
    }

    if (isTileDragging || dragStateRef.current.startedOnTile) {
      return
    }

    if (dragStateRef.current.pointerId !== event.pointerId) {
      return
    }

    const deltaX = event.clientX - dragStateRef.current.startX
    const deltaY = event.clientY - dragStateRef.current.startY
    const absX = Math.abs(deltaX)
    const absY = Math.abs(deltaY)

    if (dragStateRef.current.isHorizontal === null && (absX > 6 || absY > 6)) {
      dragStateRef.current.isHorizontal = absX > absY
      if (dragStateRef.current.isHorizontal) {
        prepareForSpaceSwitch()
      }
    }

    if (dragStateRef.current.isHorizontal !== true) {
      return
    }

    if (event.cancelable) {
      event.preventDefault()
    }

    setIsTrackDragging(true)
    setDragOffsetPx(getBoundedOffset(deltaX))
    dragStateRef.current.prevX = dragStateRef.current.lastX
    dragStateRef.current.prevTime = dragStateRef.current.lastTime
    dragStateRef.current.lastX = event.clientX
    dragStateRef.current.lastTime = performance.now()
  }

  function handlePagerPointerEnd(event: ReactPointerEvent<HTMLElement>) {
    if (isAnyOverlayOpen) {
      resetDragState()
      return
    }

    if (isTileDragging || dragStateRef.current.startedOnTile) {
      resetDragState()
      return
    }

    if (dragStateRef.current.pointerId !== event.pointerId) {
      return
    }

    if (dragStateRef.current.isHorizontal !== true) {
      resetDragState()
      return
    }

    const deltaX = event.clientX - dragStateRef.current.startX
    const timeDelta = Math.max(1, dragStateRef.current.lastTime - dragStateRef.current.prevTime)
    const velocityX = ((dragStateRef.current.lastX - dragStateRef.current.prevX) / timeDelta) * 1000
    const exceededDistance = Math.abs(deltaX) > 80
    const exceededVelocity = Math.abs(velocityX) > 500

    if ((exceededDistance || exceededVelocity) && deltaX < 0) {
      switchSpaceByOffset(1)
    } else if ((exceededDistance || exceededVelocity) && deltaX > 0) {
      switchSpaceByOffset(-1)
    }

    resetDragState()
  }

  function handlePagerWheel(event: ReactWheelEvent<HTMLElement>) {
    if (localSpaces.length <= 1 || isAnyOverlayOpen || isTileDragging || isTrackDragging) {
      return
    }

    const now = performance.now()
    const idleResetMs = 220
    const switchThresholdPx = 72

    if (now - wheelSwipeRef.current.lastEventTime > idleResetMs) {
      wheelSwipeRef.current.accumulatedX = 0
      wheelSwipeRef.current.switchedInCurrentGesture = false
    }
    wheelSwipeRef.current.lastEventTime = now

    let horizontalDelta = event.deltaX
    if (Math.abs(horizontalDelta) < 1 && event.shiftKey) {
      horizontalDelta = event.deltaY
    }

    const absX = Math.abs(horizontalDelta)
    const absY = Math.abs(event.deltaY)

    if (absX < 8 || absX < absY * 1.15) {
      return
    }

    if (wheelSwipeRef.current.switchedInCurrentGesture) {
      return
    }

    wheelSwipeRef.current.accumulatedX += horizontalDelta

    if (Math.abs(wheelSwipeRef.current.accumulatedX) < switchThresholdPx) {
      return
    }

    if (event.cancelable) {
      event.preventDefault()
    }

    prepareForSpaceSwitch()
    switchSpaceByOffset(wheelSwipeRef.current.accumulatedX > 0 ? 1 : -1)
    wheelSwipeRef.current.accumulatedX = 0
    wheelSwipeRef.current.switchedInCurrentGesture = true
  }

  const trackTransform = `translate3d(calc(${-currentSpaceIndex * 100}% + ${dragOffsetPx}px), 0, 0)`
  const trackTransition = isTrackDragging
    ? 'none'
    : `transform ${isReducedMotion ? 120 : 480}ms cubic-bezier(0.22, 1, 0.36, 1)`
  const wallpaperBlurPx = Math.round((previewSettings.backgroundBlur / 100) * 28)
  const activeWallpaperBlurPx = isViewportModalOpen
    ? Math.max(wallpaperBlurPx, 20)
    : folderModalState.isOpen ? Math.max(wallpaperBlurPx, 16) : wallpaperBlurPx
  const wallpaperScale = 1 + Math.max(wallpaperBlurPx, 20) / 100
  const wallpaperDimOpacity = (previewSettings.backgroundDim / 100) * 0.65

  return (
    <main
      className="shell"
      style={
        {
          '--folder-preview-wallpaper': isImageBackground(background)
            ? `url("${background.value}")`
            : 'none',
        } as React.CSSProperties
      }
    >
      <div
        className={`wallpaper wallpaper-default-flow ${isImageBackground(background) || isVideoBackground(background) ? 'has-custom-media' : ''}`}
        style={
          {
            '--wallpaper-blur': `${activeWallpaperBlurPx}px`,
            '--wallpaper-configured-blur': `${wallpaperBlurPx}px`,
            '--wallpaper-scale': wallpaperScale,
            '--wallpaper-dim': wallpaperDimOpacity,
          } as React.CSSProperties
        }
      >
        {background.type === 'default' ? (
          ENABLE_DYNAMIC_WALLPAPER_EXPERIMENT ? (
            <FlowingGradientBackground
              colors={LAUNEY_FLOW_COLORS}
              isAnimated={previewSettings.dynamicBackground && !isAnyOverlayOpen}
            />
          ) : (
            <div className="wallpaper-static-gradient" aria-hidden="true" />
          )
        ) : null}
        {isImageBackground(background) ? (
          <div
            className={isBackgroundVisualReady ? 'wallpaper-media wallpaper-custom-image is-ready' : 'wallpaper-media wallpaper-custom-image'}
            style={{ backgroundImage: `url("${background.value}")` }}
          />
        ) : null}
        {isVideoBackground(background) ? (
          <div className={isBackgroundVisualReady ? 'wallpaper-media wallpaper-video-background is-ready' : 'wallpaper-media wallpaper-video-background'}>
            <video
              className="wallpaper-video"
              src={background.value}
              autoPlay
              muted
              loop
              playsInline
              onLoadedData={() => setReadyBackgroundKey(backgroundLoadKey)}
              onError={() => setFailedBackgroundKey(backgroundLoadKey)}
            />
          </div>
        ) : null}
      </div>
      <section className={["home-screen", isViewportModalOpen ? "is-modal-blurred" : "", folderModalState.isOpen ? "is-folder-visible" : ""].filter(Boolean).join(" ")}>
        <Header weatherLocation={appSettings.weatherLocation} timeZone={appSettings.timeZone} language={appSettings.language} />
        <SearchField
          shouldAutoFocus={autoFocusSearch}
          searchEngine={appSettings.searchEngine}
          onSearchEngineChange={handleSearchEngineChange}
          onArrowNavigate={switchSpaceByOffset}
        />
        <section
          className={['space-heading', activeSpace.tiles.length === 0 ? 'is-empty-space' : '', folderModalState.isOpen ? 'is-folder-open' : ''].filter(Boolean).join(' ')}
          aria-live="polite"
        >
          <div className={isSpaceTitleEditing ? 'space-title-wrap is-editing' : 'space-title-wrap'}>
            <div
              className={isSpaceTitleEditing ? 'space-title-static is-editing' : 'space-title-static'}
              aria-hidden={isSpaceTitleEditing}
            >
              <h1
                key={activeSpace.id}
                className={isReducedMotion ? 'space-title-text no-motion' : 'space-title-text'}
              >
                {activeSpace.title}
              </h1>
            </div>
            <div
              className={isSpaceTitleEditing ? 'space-title-editor is-editing' : 'space-title-editor'}
              aria-hidden={!isSpaceTitleEditing}
            >
              <input
                ref={spaceTitleInputRef}
                className="space-title-input"
                value={spaceTitleDraft}
                onChange={(event) => setSpaceTitleDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    toggleSpaceTitleEditMode()
                  }
                }}
                aria-label="Название пространства"
                tabIndex={isSpaceTitleEditing ? 0 : -1}
              />
            </div>
          </div>
          <div className="space-heading-controls">
            {isSpaceTitleEditing ? (
              <button ref={editModeButtonRef} type="button" className="space-edit-button is-active" onClick={toggleSpaceTitleEditMode}>
                Сохранить
              </button>
            ) : null}
            {localSpaces.length > 1 ? (
              <SpaceDots total={localSpaces.length} activeIndex={currentSpaceIndex} onSelect={switchToSpaceByIndex} />
            ) : (
              <nav className="space-dots" aria-label="Пространства">
                <button type="button" className="space-dot is-active" aria-label="Текущее пространство" />
              </nav>
            )}
          </div>
        </section>
        <section
          className={[
            'spaces-pager-viewport',
            activeSpace.tiles.length === 0 ? 'is-empty-space' : '',
            folderModalState.isOpen ? 'is-folder-open' : '',
          ].filter(Boolean).join(' ')}
          onPointerDown={handlePagerPointerDown}
          onPointerMove={handlePagerPointerMove}
          onPointerUp={handlePagerPointerEnd}
          onPointerCancel={handlePagerPointerEnd}
          onWheel={handlePagerWheel}
          onPointerLeave={(event) => {
            if (dragStateRef.current.pointerId === event.pointerId && isTrackDragging) {
              handlePagerPointerEnd(event)
            }
          }}
        >
          <div
            className="spaces-track"
            style={{
              transform: trackTransform,
              transition: trackTransition,
            }}
          >
            {localSpaces.map((space, spaceIndex) => (
              <section className="space-page" key={space.id} aria-label={`Пространство ${space.title}`}>
                <section className="tiles-viewport" onContextMenu={handleSpaceAreaContextMenu}>
                  <TilesScrollArea isEmpty={space.tiles.length === 0}>
                    <TileGrid
                      tiles={space.tiles}
                      openFolderId={folderModalState.folderId}
                      isHydrated={areSpacesHydrated}
                      onAddUrl={openAddUrlModal}
                      onUrlContextMenu={(tile, x, y) => handleUrlContextMenu(tile, x, y)}
                      onFolderContextMenu={handleFolderContextMenu}
                      onOpenFolder={(tile, rect) => openFolderModal(tile.id, rect)}
                      onDeleteUrl={(tile) => setDeleteTarget({ tile })}
                      onDeleteFolder={setFolderDeleteTarget}
                      onTileDragStateChange={setIsTileDragging}
                      isSortableEnabled={currentSpaceIndex === spaceIndex && isGridEditMode}
                      isEditMode={isGridEditMode}
                      exitingTileIds={exitingTileIds}
                      highlightedFolderId={currentSpaceIndex === spaceIndex ? highlightedFolderId : null}
                      onReorderTiles={(nextTiles) => {
                        setSpaces((currentSpaces) =>
                          currentSpaces.map((entry) =>
                            entry.id === space.id
                              ? {
                                  ...entry,
                                  tiles: nextTiles,
                                }
                              : entry,
                          ),
                        )
                      }}
                    />
                  </TilesScrollArea>
                </section>
              </section>
            ))}
          </div>
        </section>
      </section>
      <div className={["home-corner-controls", isViewportModalOpen ? "is-modal-blurred" : "", folderModalState.isOpen ? "is-folder-visible" : ""].filter(Boolean).join(" ")}>
        <button type="button" className="home-corner-button" aria-label="Открыть настройки" onClick={() => openSettingsPanel()}>
          <GearSix size={20} weight="regular" />
        </button>
        <span className="home-corner-divider" />
        <button type="button" className="home-corner-button" aria-label="Управление пространствами" onClick={openEditSpacesModal}>
          <SquaresFour size={20} weight="regular" />
        </button>
      </div>
      {spaceMenu ? (
        <SpaceMenu
          x={spaceMenu.x}
          y={spaceMenu.y}
          canDeleteSpace={localSpaces.length > 1}
          showDeleteSpace={false}
          onAddUrl={openAddUrlModal}
          onCreateFolder={openCreateFolderModal}
          onChangeBackground={openBackgroundModal}
          onEditSpace={() => { setSpaceMenu(null); toggleSpaceTitleEditMode() }}
          onOpenWhatsNew={openWhatsNewModal}
          onDeleteSpace={openDeleteSpaceModal}
        />
      ) : null}
      {urlMenu ? (
        <UrlContextMenu
          x={urlMenu.x}
          y={urlMenu.y}
          spaces={localSpaces}
          activeSpaceId={activeSpace.id}
          onEdit={() => openEditUrlModal(urlMenu.tile)}
          onMoveToSpace={handleMoveUrlToSpace}
          onRemoveFromFolder={urlMenu.folderId ? () => { setDeleteTarget({ tile: urlMenu.tile, folderId: urlMenu.folderId }); setUrlMenu(null) } : undefined}
          onDelete={() => {
            setDeleteTarget({ tile: urlMenu.tile, folderId: urlMenu.folderId })
            setUrlMenu(null)
          }}
        />
      ) : null}
      {folderMenu ? (
        <FolderContextMenu
          x={folderMenu.x}
          y={folderMenu.y}
          spaces={localSpaces}
          activeSpaceId={activeSpace.id}
          onEdit={openEditFolderModal}
          onAdd={folderModalState.isOpen && folderModalState.folderId === folderMenu.tile.id ? openAddToFolderModal : undefined}
          onMoveToSpace={handleMoveFolderToSpace}
          onDelete={openDeleteFolderModal}
          editLabel={
            folderModalState.isOpen && folderModalState.folderId === folderMenu.tile.id
              ? 'Редактировать'
              : 'Изменить'
          }
        />
      ) : null}
      <FolderModal
        folder={openedFolder && openedFolder.kind === 'folder' ? openedFolder : null}
        isOpen={folderModalState.isOpen && Boolean(openedFolder)}
        sourceRect={folderModalState.sourceRect}
        onClose={closeFolderModal}
        onExitComplete={handleFolderModalExitComplete}
        suspendShortcuts={folderBuilderModal.isOpen || isFolderHiddenForBuilder}
        isTemporarilyHidden={isFolderHiddenForBuilder}
        onSurfaceClick={() => {
          setUrlMenu(null)
          setFolderMenu(null)
          setSpaceMenu(null)
        }}
        onOpenMenu={(folder, rect) => handleFolderContextMenu(folder, rect.left, rect.bottom + 8)}
        isEditMode={isFolderModalEditMode}
        onEditModeChange={setIsFolderModalEditMode}
        exitingTileIds={exitingTileIds}
        onDeleteItem={(tile) => {
          if (openedFolder && openedFolder.kind === 'folder') {
            setDeleteTarget({ tile, folderId: openedFolder.id })
          }
        }}
        onReorderItems={(items) => {
          if (!openedFolder || openedFolder.kind !== 'folder') {
            return
          }

          setSpaces((currentSpaces) =>
            currentSpaces.map((space) =>
              space.id === activeSpace.id
                ? {
                    ...space,
                    tiles: space.tiles.map((tile) =>
                      tile.kind === 'folder' && tile.id === openedFolder.id
                        ? { ...tile, items }
                        : tile,
                    ),
                  }
                : space,
            ),
          )
        }}
        onUrlContextMenu={(tile, x, y) =>
          openedFolder && openedFolder.kind === 'folder'
            ? handleUrlContextMenu(tile, x, y, openedFolder.id)
            : undefined
        }
      />
      <AddUrlModal
        isOpen={urlModal.isOpen}
        mode={urlModal.mode}
        initialValue={
          urlModal.tile
            ? {
                title: urlModal.tile.title,
                url: urlModal.tile.href,
                icon: urlModal.tile.icon,
                addFrame: urlModal.tile.addFrame ?? true,
                iconCustomization: urlModal.tile.iconCustomization,
                appStoreBundleId: urlModal.tile.appStoreBundleId,
              }
            : undefined
        }
        onClose={closeUrlModal}
        onSave={handleSaveUrl}
      />
      <DeleteUrlModal
        isOpen={Boolean(deleteTarget)}
        isFolderItem={Boolean(deleteTarget?.folderId)}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleDeleteUrl}
      />
      <DeleteFolderModal
        isOpen={Boolean(folderDeleteTarget)}
        title={folderDeleteTarget?.title ?? ''}
        onCancel={() => setFolderDeleteTarget(null)}
        onConfirm={handleDeleteFolder}
      />
      <DeleteSpaceModal
        isOpen={isDeleteSpaceModalOpen}
        title={activeSpace.title}
        onCancel={() => setIsDeleteSpaceModalOpen(false)}
        onConfirm={handleDeleteSpace}
      />
      <CreateSpaceModal
        isOpen={isCreateSpaceModalOpen}
        onClose={() => setIsCreateSpaceModalOpen(false)}
        onCreate={handleCreateSpace}
      />
      <CreateFolderModal
        isOpen={folderBuilderModal.isOpen}
        onExitComplete={() => setIsFolderHiddenForBuilder(false)}
        mode={folderBuilderModal.mode}
        spaces={localSpaces}
        editingFolderTitle={editingFolder?.title}
        editingFolderItems={editingFolder?.items}
        onClose={() =>
          setFolderBuilderModal((current) => ({
            ...current,
            isOpen: false,
          }))
        }
        onSubmit={handleSubmitFolder}
      />
      <PersistentModalBackdrop isOpen={isSettingsOpen || isReleaseChangelogOpen} showSettingsGlass={isSettingsOpen && !isReleaseChangelogOpen && !isBackgroundModalOpen} />
      {!isReleaseChangelogOpen && !isBackgroundModalOpen ? (
        <SettingsWindow
          isOpen={isSettingsOpen}
          draftSettings={draftAppSettings}
          requestedSection={requestedSettingsSection}
          onClose={closeSettingsPanel}
          onDraftSettingsChange={handleDraftSettingsChange}
          onOpenBackgroundPicker={openBackgroundModal}
          onNotify={showToast}
          onNotifySuccess={(text) => showToast('success', text)}
          onExport={handleExportData}
          onImport={async (file) => {
            await handleImportData(file)
          }}
          onICloudSync={handleICloudSync}
          onICloudRestore={handleICloudRestore}
          onICloudUpload={handleICloudUpload}
          onICloudChangeFolder={handleICloudChangeFolder}
          iCloudDriveState={iCloudDriveState}
        />
      ) : null}
      <ReleaseChangelogModal
        isOpen={isReleaseChangelogOpen}
        onClose={closeReleaseChangelog}
      />
      <ChangeBackgroundModal
        isOpen={isBackgroundModalOpen}
        initialValue={background}
        onClose={() => setIsBackgroundModalOpen(false)}
        onSave={handleSaveBackground}
        onNotify={showToast}
        notifyOnSuccess={!isSettingsOpen}
        showApplyToAllToggle={false}
      />
      <EditSpacesOrderModal
        isOpen={isEditSpacesModalOpen}
        spaces={localSpaces}
        onClose={() => setIsEditSpacesModalOpen(false)}
        onSave={handleSaveSpacesOrder}
        onCreate={() => { setIsEditSpacesModalOpen(false); openCreateSpaceModal() }}
      />
      {pendingICloudDriveUpdate ? (
        <ModalPortal>
          <aside className="icloud-drive-update-notice" aria-live="polite">
            <p>В iCloud Drive появились изменения пространств. Применить их?</p>
            <div className="icloud-drive-update-actions">
              <button type="button" onClick={() => void rejectICloudDriveUpdate()}>Отказаться</button>
              <button type="button" onClick={() => void acceptICloudDriveUpdate()}>Применить</button>
            </div>
          </aside>
        </ModalPortal>
      ) : null}
      <Toast message={toast} />
    </main>
  )
}

interface TilesScrollAreaProps {
  children: ReactNode
  isEmpty: boolean
}

function TilesScrollArea({ children, isEmpty }: TilesScrollAreaProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [isScrollable, setIsScrollable] = useState(false)

  useLayoutEffect(() => {
    const container = containerRef.current

    if (!container) {
      return
    }

    if (isEmpty) {
      setIsScrollable(false)
      return
    }

    const measure = () => {
      const content = container.firstElementChild
      const styles = window.getComputedStyle(container)
      const paddingTop = Number.parseFloat(styles.paddingTop) || 0
      const availableHeight = container.clientHeight - paddingTop
      const contentHeight = content instanceof HTMLElement ? content.getBoundingClientRect().height : 0
      const nextIsScrollable = contentHeight - availableHeight > 1
      setIsScrollable((current) => (current === nextIsScrollable ? current : nextIsScrollable))
    }

    measure()

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }

    const resizeObserver = new ResizeObserver(() => {
      measure()
    })

    resizeObserver.observe(container)

    if (container.firstElementChild instanceof HTMLElement) {
      resizeObserver.observe(container.firstElementChild)
    }

    window.addEventListener('resize', measure)

    return () => {
      resizeObserver.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [children, isEmpty])

  const className = [
    'tiles-scroll',
    isEmpty ? 'is-empty' : '',
    isScrollable ? 'is-scrollable' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  )
}

function collectRemoteIcons(spaces: Space[]) {
  const result = new Set<string>()

  for (const space of spaces) {
    for (const tile of space.tiles) {
      if (tile.kind === 'folder') {
        for (const item of tile.items) {
          if (isRemoteIcon(item.icon)) {
            result.add(item.icon)
          }
        }
        continue
      }

      if (isRemoteIcon(tile.icon)) {
        result.add(tile.icon)
      }
    }
  }

  return [...result]
}

function stripRestoreOrigin(tile: UrlTile): UrlTile {
  return {
    ...tile,
    restoreOrigin: undefined,
  }
}

function replaceRemoteIcons(spaces: Space[], cacheMap: Map<string, string>) {
  return spaces.map((space) => ({
    ...space,
    tiles: space.tiles.map((tile) => {
      if (tile.kind === 'folder') {
        return {
          ...tile,
          items: tile.items.map((item) =>
            cacheMap.has(item.icon)
              ? {
                  ...item,
                  icon: cacheMap.get(item.icon) ?? item.icon,
                }
              : item,
          ),
        }
      }

      return cacheMap.has(tile.icon)
        ? {
            ...tile,
            icon: cacheMap.get(tile.icon) ?? tile.icon,
          }
        : tile
    }),
  }))
}

function collectLocalIconPaths(spaces: Space[]) {
  const result = new Set<string>()

  for (const space of spaces) {
    for (const tile of space.tiles) {
      if (tile.kind === 'folder') {
        for (const item of tile.items) {
          if (isCachedIconPath(item.icon) || isLocalUserIconPath(item.icon)) {
            result.add(item.icon)
          }
        }
        continue
      }

      if (isCachedIconPath(tile.icon) || isLocalUserIconPath(tile.icon)) {
        result.add(tile.icon)
      }
    }
  }

  return result
}

function isRemoteIcon(value: string | undefined) {
  return typeof value === 'string' && /^https?:\/\//i.test(value)
}

async function preloadLocalIcon(iconPath: string) {
  if (!isCachedIconPath(iconPath) && !isLocalUserIconPath(iconPath)) {
    return
  }

  const image = new Image()
  image.src = iconPath

  if (typeof image.decode === 'function') {
    await image.decode().catch(() => undefined)
    return
  }

  await new Promise<void>((resolvePromise) => {
    image.onload = () => resolvePromise()
    image.onerror = () => resolvePromise()
  })
}

function normalizeUrl(value: string) {
  const trimmed = value.trim()

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed
  }

  return `https://${trimmed}`
}

function getUpdatedTiles(
  tiles: Space['tiles'],
  payload: AddUrlPayload,
  icon: string | undefined,
  currentTile?: UrlTile,
  folderId?: string,
): Space['tiles'] {
  const nextTile: UrlTile = {
    id: currentTile?.id ?? `url-${Date.now()}`,
    kind: 'url',
    title: payload.title,
    href: normalizeUrl(payload.url),
    accent: currentTile?.accent ?? '#8fb8ff',
    icon: icon ?? getTileFallbackIcon(payload.title),
    addFrame: payload.addFrame,
    iconCustomization: payload.iconCustomization,
    appStoreBundleId: payload.appStoreBundleId,
    restoreOrigin: currentTile?.restoreOrigin,
  }

  if (!currentTile) {
    return [...tiles, nextTile]
  }

  if (folderId) {
    return tiles.map((tile) =>
      tile.kind === 'folder' && tile.id === folderId
        ? {
            ...tile,
            items: tile.items.map((item) => (item.id === currentTile.id ? nextTile : item)),
          }
        : tile,
    )
  }

  return tiles.map((tile) => (tile.id === currentTile.id ? nextTile : tile))
}

function collectLocalIcons(space: Space) {
  const icons = space.tiles.flatMap((tile) => {
    if (tile.kind === 'folder') {
      return tile.items.map((item) => item.icon)
    }

    return [tile.icon]
  })

  return icons.filter(isLocalUserIconPath)
}

function isImageBackground(background: SpaceBackground): background is Extract<
  SpaceBackground,
  { type: 'image-url' | 'local-image' }
> {
  return background.type === 'image-url' || background.type === 'local-image'
}

function isVideoBackground(background: SpaceBackground): background is Extract<
  SpaceBackground,
  { type: 'video-url' | 'local-video' }
> {
  return background.type === 'video-url' || background.type === 'local-video'
}

function getEffectiveBackground(
  globalBackground: SpaceBackground | undefined,
  legacyBackground: SpaceBackground | undefined,
) {
  if (globalBackground && globalBackground.type !== 'default') {
    return globalBackground
  }

  if (legacyBackground && legacyBackground.type !== 'default') {
    return legacyBackground
  }

  return { type: 'default' } satisfies SpaceBackground
}

interface RgbColor {
  r: number
  g: number
  b: number
}

interface HslColor {
  h: number
  s: number
  l: number
}

async function getAdaptiveModalColors(background: SpaceBackground): Promise<{
  accent: RgbColor
}> {
  const accentColor = isImageBackground(background)
    ? await extractAccentColorFromImage(background.value)
    : isVideoBackground(background)
      ? await extractAccentColorFromVideo(background.value)
      : null

  if (!accentColor) {
    return {
      accent: WALLPAPER_ACCENT_FALLBACK,
    }
  }

  const normalizedAccent = normalizeAccentColor(accentColor)
  return {
    accent: normalizedAccent,
  }
}

async function extractAccentColorFromImage(src: string): Promise<RgbColor | null> {
  try {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.decoding = 'async'
    image.src = src

    if (typeof image.decode === 'function') {
      await image.decode()
    } else {
      await new Promise<void>((resolvePromise, rejectPromise) => {
        image.onload = () => resolvePromise()
        image.onerror = () => rejectPromise(new Error('image-load-failed'))
      })
    }

    return sampleAccentColor(image)
  } catch (error) {
    warnAboutAccentExtraction(error)
    return null
  }
}

async function extractAccentColorFromVideo(src: string): Promise<RgbColor | null> {
  const video = document.createElement('video')

  try {
    video.crossOrigin = 'anonymous'
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    video.src = src

    await new Promise<void>((resolvePromise, rejectPromise) => {
      const timeoutId = window.setTimeout(() => {
        cleanup()
        rejectPromise(new Error('video-frame-timeout'))
      }, 8000)

      const cleanup = () => {
        window.clearTimeout(timeoutId)
        video.removeEventListener('loadeddata', handleLoadedData)
        video.removeEventListener('error', handleError)
      }
      const handleLoadedData = () => {
        cleanup()
        resolvePromise()
      }
      const handleError = () => {
        cleanup()
        rejectPromise(new Error('video-frame-load-failed'))
      }

      video.addEventListener('loadeddata', handleLoadedData, { once: true })
      video.addEventListener('error', handleError, { once: true })
      video.load()
    })

    return sampleAccentColor(video)
  } catch (error) {
    warnAboutAccentExtraction(error)
    return null
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}

function sampleAccentColor(source: CanvasImageSource): RgbColor | null {
  const sampleSize = 48
  const canvas = document.createElement('canvas')
  canvas.width = sampleSize
  canvas.height = sampleSize

  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    return null
  }

  context.drawImage(source, 0, 0, sampleSize, sampleSize)
  const { data } = context.getImageData(0, 0, sampleSize, sampleSize)
  let redTotal = 0
  let greenTotal = 0
  let blueTotal = 0
  let sampleCount = 0

  for (let index = 0; index < data.length; index += 4) {
    const alpha = data[index + 3] / 255
    if (alpha < 0.5) {
      continue
    }

    const red = data[index]
    const green = data[index + 1]
    const blue = data[index + 2]
    const brightness = getRelativeBrightness(red, green, blue)
    const saturation = getRgbSaturation(red, green, blue)

    if (brightness < 0.18 || brightness > 0.92 || saturation < 0.12) {
      continue
    }

    redTotal += red
    greenTotal += green
    blueTotal += blue
    sampleCount += 1
  }

  if (sampleCount < 12) {
    return null
  }

  return {
    r: Math.round(redTotal / sampleCount),
    g: Math.round(greenTotal / sampleCount),
    b: Math.round(blueTotal / sampleCount),
  }
}

function warnAboutAccentExtraction(error: unknown) {
  if (!hasWarnedAboutAccentExtraction && import.meta.env.DEV) {
    hasWarnedAboutAccentExtraction = true
    console.warn('Unable to extract wallpaper accent for interface accents.', error)
  }
}

function normalizeAccentColor(color: RgbColor): RgbColor {
  const hsl = rgbToHsl(color)
  return hslToRgb({
    h: hsl.h,
    s: Math.min(hsl.s, 0.35),
    l: Math.min(0.42, Math.max(0.28, hsl.l)),
  })
}

function formatRgbCss(color: RgbColor) {
  return `${color.r}, ${color.g}, ${color.b}`
}

function updateBrowserThemeColor(color: RgbColor) {
  const browserTint: RgbColor = {
    r: Math.round(color.r * 0.45),
    g: Math.round(color.g * 0.45),
    b: Math.round(color.b * 0.45),
  }
  const cssColor = `rgb(${formatRgbCss(browserTint)})`
  const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  themeColor?.setAttribute('content', cssColor)
  document.documentElement.style.backgroundColor = cssColor
  document.body.style.backgroundColor = cssColor
}

function getRelativeBrightness(red: number, green: number, blue: number) {
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255
}

function getRgbSaturation(red: number, green: number, blue: number) {
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)

  if (max === 0) {
    return 0
  }

  return (max - min) / max
}

function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const red = r / 255
  const green = g / 255
  const blue = b / 255
  const max = Math.max(red, green, blue)
  const min = Math.min(red, green, blue)
  const lightness = (max + min) / 2

  if (max === min) {
    return { h: 0, s: 0, l: lightness }
  }

  const delta = max - min
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min)
  let hue = 0

  if (max === red) {
    hue = (green - blue) / delta + (green < blue ? 6 : 0)
  } else if (max === green) {
    hue = (blue - red) / delta + 2
  } else {
    hue = (red - green) / delta + 4
  }

  return { h: hue / 6, s: saturation, l: lightness }
}

function hslToRgb({ h, s, l }: HslColor): RgbColor {
  if (s === 0) {
    const value = Math.round(l * 255)
    return { r: value, g: value, b: value }
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const red = hueToRgb(p, q, h + 1 / 3)
  const green = hueToRgb(p, q, h)
  const blue = hueToRgb(p, q, h - 1 / 3)

  return {
    r: Math.round(red * 255),
    g: Math.round(green * 255),
    b: Math.round(blue * 255),
  }
}

function hueToRgb(p: number, q: number, t: number) {
  let hue = t

  if (hue < 0) {
    hue += 1
  }

  if (hue > 1) {
    hue -= 1
  }

  if (hue < 1 / 6) {
    return p + (q - p) * 6 * hue
  }

  if (hue < 1 / 2) {
    return q
  }

  if (hue < 2 / 3) {
    return p + (q - p) * (2 / 3 - hue) * 6
  }

  return p
}

function mergeSettingsSyncMeta(primary: AppSettings, fallback?: Partial<AppSettings> | null) {
  return sanitizeAppSettings({
    ...primary,
    syncMeta: {
      lastExportAt: primary.syncMeta.lastExportAt ?? fallback?.syncMeta?.lastExportAt ?? null,
      lastImportAt: primary.syncMeta.lastImportAt ?? fallback?.syncMeta?.lastImportAt ?? null,
      iCloudEnabled: primary.syncMeta.iCloudEnabled || fallback?.syncMeta?.iCloudEnabled === true,
      lastICloudSyncAt: primary.syncMeta.lastICloudSyncAt ?? fallback?.syncMeta?.lastICloudSyncAt ?? null,
    },
  })
}

function readAcknowledgedICloudDriveVersion() {
  try {
    return window.localStorage.getItem(ICLOUD_DRIVE_ACKNOWLEDGED_VERSION_KEY)
  } catch {
    return null
  }
}

function rememberICloudDriveVersion(version: string | null | undefined) {
  if (!version) return
  try {
    window.localStorage.setItem(ICLOUD_DRIVE_ACKNOWLEDGED_VERSION_KEY, version)
  } catch {
    // A missed acknowledgement is safe: the normal settings metadata still backs it up.
  }
}
