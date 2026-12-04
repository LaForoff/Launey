import {
  Children,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type UIEvent as ReactUIEvent,
} from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { createPortal } from 'react-dom'
import {
  ArrowsClockwise,
  DownloadSimple,
  FolderSimple,
  UploadSimple,
  X,
} from '@phosphor-icons/react'
import sidebarAboutIcon from '../../assets/settings-sidebar/about.png'
import sidebarSyncIcon from '../../assets/settings-redesign/sync.svg'
import sidebarThemeIcon from '../../assets/settings-redesign/appearance.svg'
import sidebarUpdateIcon from '../../assets/settings-sidebar/update.png'
import sidebarWeatherIcon from '../../assets/settings-redesign/weather.svg'
import weatherHeroIcon from '../../assets/settings-redesign/weather-hero.svg'
import updateHeroIcon from '../../assets/settings-redesign/update-hero.svg'
import languageIcon from '../../assets/settings-redesign/language.svg'
import languageHeroIcon from '../../assets/settings-redesign/language-hero.svg'
import selectArrow from '../../assets/settings-redesign/arrow-right.svg'
import syncHeroIcon from '../../assets/settings-redesign/sync-hero.svg'
import updateBadgeIcon from '../../assets/settings-redesign/info-badge.svg'
import updateStatusIcon from '../../assets/settings-redesign/info-status.svg'
import updateDownloadIcon from '../../assets/settings-redesign/download.svg'
import { WHATS_NEW_OUTRO_PAGE } from './whatsNewData'
import settingsLogo from '../../assets/settings-redesign/logo.png'
import appearanceHeroIcon from '../../assets/settings-redesign/appearance-hero.svg'
import themeDark from '../../assets/theme-dark.png'
import themeLight from '../../assets/theme-light.png'
import themeSystem from '../../assets/theme-system.png'
import { APP_VERSION } from '../../config/buildInfo'
import type { AppearanceTheme, AppSettings, SyncMeta } from '../../lib/settingsApi'
import { formatDateTime } from '../../lib/formatBuildDate'
import type { LauneyExportFile } from '../../lib/launeySync'
import { listAutomaticBackups, openAutomaticBackupFolder, readAutomaticBackup, unpackAutomaticBackup, type AutomaticBackupStatus } from '../../lib/syncApi'
import {
  downloadUpdateAsset,
  requestNativeUpdateCheck,
  requestNativeUpdateStatus,
  getStoredCurrentReleaseDetails,
  type UpdateRelease,
} from '../../lib/updateService'
import { searchWeatherCities, type WeatherCitySuggestion } from '../../lib/weatherApi'
import type { SpaceBackground } from '../../types/space'
import { ModalPortal } from './ModalPortal'
import {
  MODAL_DURATION,
  MODAL_EASE,
  getCenteredModalAnimation,
  getModalBackdropAnimation,
} from './modalMotion'
import { Switch } from '../ui/Switch'
import { getICloudSyncStatus, type ICloudSyncStatus } from '../../lib/syncApi'
import { UpdateReleaseModalSurface } from './UpdateAvailableModal'
import type { ICloudDriveState } from '../layout/Shell'
import './SettingsWindow.css'

export type SettingsSection = 'sync' | 'appearance' | 'language' | 'weather' | 'about' | 'updates'

const SHOW_UPDATES_SECTION = true
// Dynamic wallpaper remains an opt-in experiment in the codebase until its renderer
// is replaced with a lightweight implementation.
const SHOW_DYNAMIC_WALLPAPER_CONTROL = false
const SHOW_APPEARANCE_THEME_CONTROL = false
const LAST_SETTINGS_SECTION_STORAGE_KEY = 'launey:last-settings-section'
const UPDATE_CHECK_STATUS_POLL_INTERVAL_MS = 700
const UPDATE_CHECK_STATUS_TIMEOUT_MS = 120_000

interface SettingsSliderProps {
  ariaLabel: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  onInteractionStart?: () => void
  onInteractionEnd?: () => void
}

interface SettingsWindowProps {
  isOpen: boolean
  draftSettings: AppSettings
  requestedSection?: SettingsSection | null
  onClose: () => void
  onDraftSettingsChange: (updater: (current: AppSettings) => AppSettings) => void
  onOpenBackgroundPicker: () => void
  onNotify: (type: 'warning' | 'error', text: string) => void
  onNotifySuccess: (text: string) => void
  onExport: () => Promise<void>
  onImport: (file: LauneyExportFile) => Promise<void>
  onICloudSync: (enabled: boolean) => Promise<void>
  onICloudRestore: () => Promise<void>
  onICloudUpload: () => Promise<void>
  onICloudChangeFolder: () => Promise<void>
  iCloudDriveState: ICloudDriveState
}

type SidebarItem = {
  id: SettingsSection
  label: string
  icon: string
}

const BASE_SIDEBAR_ITEMS: SidebarItem[] = [
  { id: 'sync', label: 'iCloud и бэкап', icon: sidebarSyncIcon },
  { id: 'appearance', label: 'Внешний вид', icon: sidebarThemeIcon },
  { id: 'language', label: 'Язык и время', icon: languageIcon },
  { id: 'weather', label: 'Погода', icon: sidebarWeatherIcon },
  { id: 'updates', label: 'Обновления', icon: sidebarUpdateIcon },
  { id: 'about', label: 'О приложении', icon: sidebarAboutIcon },
]

const SIDEBAR_ITEMS = BASE_SIDEBAR_ITEMS.filter(({ id }) => id !== 'about' && id !== 'updates')

export function SettingsWindow({
  isOpen,
  draftSettings,
  requestedSection = null,
  onClose,
  onDraftSettingsChange,
  onOpenBackgroundPicker,
  onNotify,
  onNotifySuccess,
  onExport,
  onImport,
  onICloudSync,
  onICloudRestore,
  onICloudUpload,
  onICloudChangeFolder,
  iCloudDriveState,
}: SettingsWindowProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())

  return (
    <ModalPortal>
      <AnimatePresence>
        {isOpen ? (
          <SettingsWindowContent
            draftSettings={draftSettings}
            requestedSection={requestedSection}
            onClose={onClose}
            onDraftSettingsChange={onDraftSettingsChange}
            onOpenBackgroundPicker={onOpenBackgroundPicker}
            onNotify={onNotify}
            onNotifySuccess={onNotifySuccess}
            onExport={onExport}
            onImport={onImport}
            onICloudSync={onICloudSync}
            onICloudRestore={onICloudRestore}
            onICloudUpload={onICloudUpload}
            onICloudChangeFolder={onICloudChangeFolder}
            iCloudDriveState={iCloudDriveState}
            shouldReduceMotion={shouldReduceMotion}
          />
        ) : null}
      </AnimatePresence>
    </ModalPortal>
  )
}

interface SettingsWindowContentProps extends Omit<SettingsWindowProps, 'isOpen'> {
  shouldReduceMotion: boolean
}

function SettingsWindowContent({
  draftSettings,
  requestedSection,
  onClose,
  onDraftSettingsChange,
  onOpenBackgroundPicker,
  onNotify,
  onNotifySuccess,
  onExport,
  onImport,
  onICloudSync,
  onICloudRestore,
  onICloudUpload,
  onICloudChangeFolder,
  iCloudDriveState,
  shouldReduceMotion,
}: SettingsWindowContentProps) {
  const [activeSection, setActiveSection] = useState<SettingsSection>(() => {
    try {
      const storedSection = window.localStorage.getItem(LAST_SETTINGS_SECTION_STORAGE_KEY)
      const isKnownSection = storedSection === 'about' || SIDEBAR_ITEMS.some(({ id }) => id === storedSection)

      return isKnownSection ? (storedSection as SettingsSection) : 'sync'
    } catch {
      return 'sync'
    }
  })
  const [availableVersion, setAvailableVersion] = useState('')
  const [isChecking, setIsChecking] = useState(false)
  const updateCheckRunRef = useRef(0)
  const [isPreviewingWallpaper, setIsPreviewingWallpaper] = useState(false)
  const [isImportConfirmationVisible, setIsImportConfirmationVisible] = useState(false)
  const [releaseNotesRelease, setReleaseNotesRelease] = useState<UpdateRelease | null>(null)

  useEffect(() => {
    let active = true
    const refresh = () => { void requestNativeUpdateStatus().then((status) => { if (active) setAvailableVersion(status.availableVersion) }).catch(() => {}) }
    refresh()
    const timer = window.setInterval(refresh, 2000)
    return () => { active = false; window.clearInterval(timer); updateCheckRunRef.current += 1 }
  }, [])

  async function handleCheckNow() {
    if (isChecking) return
    const runId = ++updateCheckRunRef.current
    setIsChecking(true)
    onNotifySuccess('Launey начал поиск новой версии')
    try {
      await requestNativeUpdateCheck()
      await waitForNativeUpdateCheckToFinish(() => updateCheckRunRef.current !== runId)
    } catch (error) {
      console.error('[updates] native check failed', error)
      onNotify('error', 'Не удалось открыть проверку обновлений')
    } finally {
      if (updateCheckRunRef.current === runId) setIsChecking(false)
    }
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (isImportConfirmationVisible) return
        if (releaseNotesRelease) {
          setReleaseNotesRelease(null)
          return
        }

        onClose()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose, releaseNotesRelease, isImportConfirmationVisible])

  useEffect(() => {
    if (!isPreviewingWallpaper) {
      return
    }

    function stopPreview() {
      setIsPreviewingWallpaper(false)
    }

    window.addEventListener('pointerup', stopPreview, true)
    window.addEventListener('pointercancel', stopPreview, true)

    return () => {
      window.removeEventListener('pointerup', stopPreview, true)
      window.removeEventListener('pointercancel', stopPreview, true)
    }
  }, [isPreviewingWallpaper])

  useEffect(() => {
    if (requestedSection) {
      const nextSection = !SHOW_UPDATES_SECTION && requestedSection === 'updates' ? 'about' : requestedSection
      setActiveSection(nextSection)
    }
  }, [requestedSection])

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_SETTINGS_SECTION_STORAGE_KEY, activeSection)
    } catch {
      // Settings remain usable when persistent storage is unavailable.
    }
  }, [activeSection])

  const backgroundLabel = useMemo(() => getBackgroundLabel(draftSettings.background), [draftSettings.background])

  function handleBackdropPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!isImportConfirmationVisible && event.target === event.currentTarget) {
      onClose()
    }
  }

  function handleSectionChange(section: SettingsSection) {
    setActiveSection(section)
  }

  return (
    <motion.div
      className={isPreviewingWallpaper ? 'modal-backdrop settings-window-backdrop is-previewing' : 'modal-backdrop settings-window-backdrop'}
      role="presentation"
      {...getModalBackdropAnimation(shouldReduceMotion)}
      transition={{ duration: shouldReduceMotion ? 0.14 : 0.24, ease: MODAL_EASE }}
      onPointerDown={handleBackdropPointerDown}
    >
      <motion.section
        className={[
          'settings-window',
          `settings-window-section-${activeSection}`,
          isPreviewingWallpaper ? 'is-previewing' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label="Настройки"
        aria-hidden={isImportConfirmationVisible || undefined}
        style={{ visibility: isImportConfirmationVisible ? 'hidden' : 'visible' }}
        {...getCenteredModalAnimation(shouldReduceMotion)}
        transition={{ duration: shouldReduceMotion ? 0.18 : MODAL_DURATION, ease: MODAL_EASE }}
      >
        <aside className="settings-sidebar">
          <div className="settings-sidebar-title">Настройки</div>
          <nav className="settings-sidebar-nav" aria-label="Разделы настроек">
            {SIDEBAR_ITEMS.map(({ id, label, icon }) => (
              <button
                key={id}
                type="button"
                className={activeSection === id ? 'settings-sidebar-item is-active' : 'settings-sidebar-item'}
                onClick={() => handleSectionChange(id)}
              >
                <span className="settings-sidebar-icon">
                  <img src={icon} alt="" aria-hidden="true" />
                </span>
                <span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="settings-sidebar-footer">
            {availableVersion ? <div className="settings-update-badge"><img src={updateBadgeIcon} alt="" />Доступна новая версия</div> : null}
            <div className="settings-sidebar-app">
              <button type="button" className="settings-sidebar-app-info" onClick={() => handleSectionChange('about')} aria-label="О приложении Launey">
                <img src={settingsLogo} alt="" />
                <span><strong>Launey</strong><small>Версия: {APP_VERSION}</small></span>
              </button>
              {availableVersion ? <button type="button" className="settings-sidebar-update" disabled={isChecking} onClick={() => void handleCheckNow()}>Обновить</button> : null}
            </div>
          </div>
        </aside>

        <div className="settings-content">
          <button type="button" className="settings-window-close" aria-label="Закрыть настройки" onClick={onClose}>
            <X size={18} weight="bold" />
          </button>

          {activeSection === 'sync' ? (
            <SyncSection
              syncMeta={draftSettings.syncMeta}
              onNotify={onNotify}
              onNotifySuccess={onNotifySuccess}
              onExport={onExport}
              onImport={onImport}
              onICloudSync={onICloudSync}
              onICloudRestore={onICloudRestore}
              onICloudUpload={onICloudUpload}
              onICloudChangeFolder={onICloudChangeFolder}
              iCloudDriveState={iCloudDriveState}
              onConfirmationVisibilityChange={setIsImportConfirmationVisible}
            />
          ) : null}

          {activeSection === 'appearance' ? (
            <AppearanceSection
              settings={draftSettings}
              backgroundLabel={backgroundLabel}
              onChangeSettings={onDraftSettingsChange}
              onOpenBackgroundPicker={onOpenBackgroundPicker}
              onPreviewStart={() => setIsPreviewingWallpaper(true)}
              onPreviewEnd={() => setIsPreviewingWallpaper(false)}
            />
          ) : null}

          {activeSection === 'language' ? (
            <LanguageSection language={draftSettings.language} timeZone={draftSettings.timeZone} onLanguageChange={(language) => onDraftSettingsChange((current) => ({ ...current, language }))} onTimeZoneChange={(timeZone) => onDraftSettingsChange((current) => ({ ...current, timeZone }))} />
          ) : null}

          {activeSection === 'weather' ? (
            <WeatherSection
              weatherLocation={draftSettings.weatherLocation}
              onChange={(value) =>
                onDraftSettingsChange((current) => ({ ...current, weatherLocation: value }))
              }
            />
          ) : null}

          {(activeSection === 'about' || (SHOW_UPDATES_SECTION && activeSection === 'updates')) ? (
            <UpdatesSection
              settings={draftSettings}
              onChangeSettings={onDraftSettingsChange}
              availableVersion={availableVersion}
              isChecking={isChecking}
              onCheckNow={handleCheckNow}
              />
          ) : null}
        </div>
      </motion.section>
      <AnimatePresence>
        {releaseNotesRelease ? (
          <ReleaseNotesModal
            release={releaseNotesRelease}
            onClose={() => setReleaseNotesRelease(null)}
            onNotify={onNotify}
            onNotifySuccess={onNotifySuccess}
            shouldReduceMotion={shouldReduceMotion}
          />
        ) : null}
      </AnimatePresence>
    </motion.div>
  )
}

function SettingsSectionShell({
  className = '',
  children,
}: {
  className?: string
  children: ReactNode
}) {
  const [isScrolled, setIsScrolled] = useState(false)
  const childItems = Children.toArray(children)
  const [header, ...content] = childItems

  function handleScroll(event: ReactUIEvent<HTMLDivElement>) {
    const nextIsScrolled = event.currentTarget.scrollTop > 1
    setIsScrolled((current) => (current === nextIsScrolled ? current : nextIsScrolled))
  }

  return (
    <div
      className={[
        'settings-section',
        className,
        isScrolled ? 'is-scrolled' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {header}
      <div className="settings-section-scroll" onScroll={handleScroll}>
        {content}
      </div>
    </div>
  )
}

interface SyncSectionProps {
  syncMeta: SyncMeta
  onNotify: (type: 'warning' | 'error', text: string) => void
  onNotifySuccess: (text: string) => void
  onExport: () => Promise<void>
  onImport: (file: LauneyExportFile) => Promise<void>
  onICloudSync: (enabled: boolean) => Promise<void>
  onICloudRestore: () => Promise<void>
  onICloudUpload: () => Promise<void>
  onICloudChangeFolder: () => Promise<void>
  iCloudDriveState: ICloudDriveState
  onConfirmationVisibilityChange: (visible: boolean) => void
}

function SyncSection({ syncMeta, onNotify, onNotifySuccess, onExport, onImport, onICloudSync, onICloudRestore, onICloudUpload, onICloudChangeFolder, iCloudDriveState, onConfirmationVisibilityChange }: SyncSectionProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const [isExporting, setIsExporting] = useState(false)
  const [isImporting, setIsImporting] = useState(false)
  const [pendingFile, setPendingFile] = useState<LauneyExportFile | null>(null)
  const [pendingBackupName, setPendingBackupName] = useState<string | null>(null)
  const [backupStatus, setBackupStatus] = useState<AutomaticBackupStatus | null>(null)
  const [backupStatusFailed, setBackupStatusFailed] = useState(false)
  const [loadingBackup, setLoadingBackup] = useState<string | null>(null)
  const [isICloudWorking, setIsICloudWorking] = useState(false)
  const [iCloudStatus, setICloudStatus] = useState<ICloudSyncStatus | null>(null)
  const displayedICloudSyncAt = iCloudStatus?.updatedAt ?? syncMeta.lastICloudSyncAt

  useEffect(() => {
    let active = true
    const refresh = () => {
      void listAutomaticBackups().then((status) => {
        if (active) { setBackupStatus(status); setBackupStatusFailed(false) }
      }).catch(() => { if (active) setBackupStatusFailed(true) })
    }
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])

  useEffect(() => {
    if (!syncMeta.iCloudEnabled) {
      setICloudStatus(null)
      return
    }
    void getICloudSyncStatus().then(setICloudStatus).catch(() => setICloudStatus(null))
  }, [syncMeta.iCloudEnabled, syncMeta.lastICloudSyncAt])

  async function handleICloudToggle() {
    if (isICloudWorking) return
    try {
      setIsICloudWorking(true)
      await onICloudSync(!syncMeta.iCloudEnabled)
      onNotifySuccess(syncMeta.iCloudEnabled ? 'Синхронизация iCloud Drive выключена' : 'Синхронизация iCloud Drive включена')
    } catch {
      onNotify('error', 'Не удалось подключить iCloud. Проверьте вход в учётную запись.')
    } finally {
      setIsICloudWorking(false)
    }
  }

  async function handleICloudRestore() {
    if (isICloudWorking) return
    try {
      setIsICloudWorking(true)
      await onICloudRestore()
      onNotifySuccess('Данные загружены из iCloud')
      window.setTimeout(() => window.location.reload(), 400)
    } catch {
      onNotify('warning', 'В iCloud пока нет данных Launey')
    } finally {
      setIsICloudWorking(false)
    }
  }

  async function handleICloudUpload() {
    if (isICloudWorking) return
    try {
      setIsICloudWorking(true)
      await onICloudUpload()
      const status = await getICloudSyncStatus()
      setICloudStatus(status)
      onNotifySuccess('Данные выгружены в iCloud')
    } catch {
      onNotify('error', 'Не удалось выгрузить данные в iCloud')
    } finally {
      setIsICloudWorking(false)
    }
  }

  async function handleICloudChangeFolder() {
    if (isICloudWorking) return
    try {
      setIsICloudWorking(true)
      await onICloudChangeFolder()
      setICloudStatus(await getICloudSyncStatus())
    } catch {
      onNotify('error', 'Не удалось сменить папку iCloud Drive')
    } finally {
      setIsICloudWorking(false)
    }
  }

  async function handleExport() {
    if (isExporting || isImporting) {
      return
    }

    try {
      setIsExporting(true)
      await onExport()
      onNotifySuccess('Экспорт Launey готов')
    } catch {
      onNotify('error', 'Не удалось выполнить экспорт')
    } finally {
      setIsExporting(false)
    }
  }

  async function handleImportFile(file: File) {
    try {
      const parsed = file.name.toLowerCase().endsWith('.zip')
        ? await unpackAutomaticBackup(file)
        : JSON.parse(await file.text()) as LauneyExportFile
      if (!parsed || parsed.app !== 'Launey' || !Array.isArray(parsed.spaces)) {
        throw new Error('invalid-file')
      }
      setPendingBackupName(null)
      onConfirmationVisibilityChange(true)
      setPendingFile(parsed)
    } catch {
      onNotify('error', 'Файл импорта повреждён')
    }
  }

  async function prepareBackupRestore(name: string) {
    if (loadingBackup || isImporting || isExporting) return
    setLoadingBackup(name)
    try {
      const file = await readAutomaticBackup(name)
      setPendingBackupName(name)
      onConfirmationVisibilityChange(true)
      setPendingFile(file)
    } catch {
      onNotify('error', 'Не удалось прочитать резервную копию')
    } finally { setLoadingBackup(null) }
  }

  async function confirmImport() {
    if (!pendingFile) {
      return
    }

    try {
      setIsImporting(true)
      await onImport(pendingFile)
      setPendingFile(null)
      onNotifySuccess('Импорт завершён. Обновляем Launey...')
      window.setTimeout(() => {
        window.location.reload()
      }, 400)
    } catch {
      onNotify('error', 'Не удалось выполнить импорт')
    } finally {
      setIsImporting(false)
    }
  }

  return (
    <>
      <SettingsSectionShell>
        <header className="settings-section-header">
          <h2>iCloud и бэкап</h2>
        </header>

        <div className="settings-info-card settings-hero-card">
          <img src={syncHeroIcon} alt="" aria-hidden="true" />
          <p>
            Сохраняйте и переносите свои пространства, папки и URL между устройствами.
          </p>
        </div>

        <div className="settings-stack settings-sync-stack">
          <article className={`settings-card settings-card-split ${syncMeta.iCloudEnabled ? '' : 'settings-icloud-card-inactive'}`}>
            <div className="settings-card-copy">
              <div className="settings-icloud-title-row">
                <h3>iCloud Drive</h3>
              </div>
              <p>
                Синхронизируйте пространства и настройки между своими Mac.
              </p>
              <span className="settings-card-meta settings-icloud-meta">
                <span className={`settings-icloud-status is-${syncMeta.iCloudEnabled ? iCloudDriveState : 'inactive'}`}>
                  <i aria-hidden="true" />{getICloudStateLabel(syncMeta.iCloudEnabled ? iCloudDriveState : 'inactive')}
                </span>
                {syncMeta.iCloudEnabled && displayedICloudSyncAt ? (
                  <span className="settings-icloud-last-sync">
                    <ArrowsClockwise size={14} weight="bold" aria-hidden="true" />
                    {formatDateTime(displayedICloudSyncAt)}
                  </span>
                ) : null}
              </span>
              {syncMeta.iCloudEnabled && iCloudStatus?.folderPath ? (
                <span className="settings-icloud-path" title={iCloudStatus.folderPath}>
                  <span>{iCloudStatus.folderPath}</span>
                </span>
              ) : null}
            </div>
            <div className="settings-card-actions">
              <Switch
                checked={syncMeta.iCloudEnabled}
                disabled={isICloudWorking}
                onChange={() => void handleICloudToggle()}
                ariaLabel="Включить синхронизацию iCloud Drive"
              />
            </div>
            {syncMeta.iCloudEnabled ? (
              <div className="settings-icloud-actions">
                <button type="button" className="settings-inline-button settings-icloud-download" onClick={() => void handleICloudRestore()} disabled={isICloudWorking || iCloudDriveState !== 'remoteChanges'}>
                  <DownloadSimple size={15} weight="bold" /><span>Загрузить</span>
                </button>
                <button type="button" className="settings-inline-button settings-icloud-upload" onClick={() => void handleICloudUpload()} disabled={isICloudWorking || iCloudDriveState === 'current'}>
                  <UploadSimple size={15} weight="bold" /><span>Выгрузить</span>
                </button>
                <button type="button" className="settings-inline-button settings-icloud-change-folder" onClick={() => void handleICloudChangeFolder()} disabled={isICloudWorking}>
                  <FolderSimple size={15} weight="fill" /><span>Сменить папку</span>
                </button>
              </div>
            ) : null}
          </article>

          <article className="settings-card settings-card-split settings-backup-card">
            <div className="settings-card-copy">
              <h3>Автосохранение</h3>
              <p>Лони сохраняет до трёх ежедневных копий на этом Mac, когда приложение открыто.</p>
              {backupStatus?.folderPath ? (
                <button type="button" className="settings-icloud-path settings-backup-path" title={backupStatus.folderPath} onClick={() => { void openAutomaticBackupFolder().catch(() => onNotify('error', 'Не удалось открыть папку с копиями')) }}>
                  <span>{backupStatus.folderPath}</span>
                </button>
              ) : <span className="settings-card-meta">{backupStatusFailed ? 'Папка недоступна' : 'Загружаем папку…'}</span>}
            </div>
            <button className="settings-inline-button settings-backup-folder-button" type="button" onClick={() => {
              void openAutomaticBackupFolder().catch(() => onNotify('error', 'Не удалось открыть папку с копиями'))
            }}>
              <FolderSimple size={15} weight="fill" />
              <span>Открыть папку</span>
            </button>
            {backupStatus?.backups.length ? (
              <div className="settings-backup-list" aria-label="Резервные копии">
                {backupStatus.backups.map((backup) => (
                  <div className="settings-backup-row" key={backup.name}>
                    <div className="settings-backup-row-copy">
                      <span className="settings-backup-row-title">Резервная копия</span>
                      <span className="settings-backup-row-date">{formatDateTime(backup.createdAt)}</span>
                    </div>
                    <button type="button" className="settings-backup-restore" disabled={Boolean(loadingBackup) || isImporting || isExporting} onClick={() => void prepareBackupRestore(backup.name)}>
                      {loadingBackup === backup.name ? 'Открываем…' : 'Восстановить'}
                    </button>
                  </div>
                ))}
              </div>
            ) : backupStatus ? <p className="settings-backup-empty">Копий пока нет</p> : null}
          </article>

          <article className="settings-card settings-card-split">
            <div className="settings-card-copy">
              <h3>Экспорт</h3>
              <p>
                Сохраните все пространства, папки, URL и настройки в единый файл, чтобы быстро
                перенести или восстановить своё рабочее пространство Launey в любой момент.
              </p>
              <span className="settings-card-meta">Последний экспорт: {formatDateTime(syncMeta.lastExportAt)}</span>
            </div>
            <button type="button" className="settings-inline-button" onClick={handleExport} disabled={isExporting || isImporting}>
              <DownloadSimple size={15} weight="fill" />
              <span>{isExporting ? 'Экспорт…' : 'Экспорт'}</span>
            </button>
          </article>

          <article className="settings-card settings-card-split">
            <div className="settings-card-copy">
              <h3>Импорт</h3>
              <p>
                Импортируйте ранее сохранённый файл, чтобы мгновенно восстановить структуру пространств,
                папок и URL на другом устройстве или после переустановки браузера.
              </p>
              <span className="settings-card-meta">Последний импорт: {formatDateTime(syncMeta.lastImportAt)}</span>
            </div>
            <label className="settings-inline-button settings-inline-file-button">
              <UploadSimple size={15} weight="fill" />
              <span>{isImporting ? 'Импорт…' : 'Импорт'}</span>
              <input
                type="file"
                accept=".launeyexport,.zip,application/json,application/zip"
                disabled={isExporting || isImporting}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) {
                    void handleImportFile(file)
                  }
                  event.currentTarget.value = ''
                }}
              />
            </label>
          </article>
        </div>
      </SettingsSectionShell>
      <ModalPortal>
        <AnimatePresence onExitComplete={() => onConfirmationVisibilityChange(false)}>
          {pendingFile ? (
            <motion.div
              className="modal-backdrop modal-backdrop-strong"
              role="presentation"
              {...getModalBackdropAnimation(shouldReduceMotion)}
              transition={{ duration: shouldReduceMotion ? 0.14 : 0.24, ease: MODAL_EASE }}
            >
              <motion.section
                className="add-url-modal delete-url-modal"
                {...getCenteredModalAnimation(shouldReduceMotion)}
                transition={{ duration: shouldReduceMotion ? 0.18 : MODAL_DURATION, ease: MODAL_EASE }}
              >
                <div className="modal-header">
                  <h2>{pendingBackupName ? 'Восстановить копию?' : 'Импортировать данные?'}</h2>
                </div>
                <p className="delete-url-text">
                  {pendingBackupName ? 'Восстановление заменит текущие пространства и настройки. Продолжить?' : 'Импорт заменит текущие пространства и настройки. Продолжить?'}
                </p>
                <div className="modal-actions">
                  <button className="modal-button modal-button-secondary" type="button" onClick={() => setPendingFile(null)} disabled={isImporting}>
                    Отмена
                  </button>
                  <button className="modal-button modal-button-danger" type="button" onClick={() => void confirmImport()} disabled={isImporting}>
                    {pendingBackupName ? 'Восстановить' : 'Импортировать'}
                  </button>
                </div>
              </motion.section>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </ModalPortal>
    </>
  )
}

function getICloudStateLabel(state: ICloudDriveState) {
  switch (state) {
    case 'remoteChanges': return 'Есть изменения'
    case 'localChanges': return 'Не выгружено'
    case 'error': return 'Ошибка'
    case 'inactive': return 'Синхронизация выключена'
    default: return 'Актуально'
  }
}

interface AppearanceSectionProps {
  settings: AppSettings
  backgroundLabel: string
  onChangeSettings: (updater: (current: AppSettings) => AppSettings) => void
  onOpenBackgroundPicker: () => void
  onPreviewStart: () => void
  onPreviewEnd: () => void
}

const THEME_OPTIONS: Array<{
  value: AppearanceTheme
  label: string
  image: string
}> = [
  { value: 'system', label: 'Системное', image: themeSystem },
  { value: 'light', label: 'Светлое', image: themeLight },
  { value: 'dark', label: 'Тёмное', image: themeDark },
]

function AppearanceSection({
  settings,
  backgroundLabel,
  onChangeSettings,
  onOpenBackgroundPicker,
  onPreviewStart,
  onPreviewEnd,
}: AppearanceSectionProps) {
  const [previewBlur, setPreviewBlur] = useState(settings.backgroundBlur)
  const [previewDim, setPreviewDim] = useState(settings.backgroundDim)

  useEffect(() => {
    setPreviewBlur(settings.backgroundBlur)
    setPreviewDim(settings.backgroundDim)
  }, [settings.backgroundBlur, settings.backgroundDim])

  return (
    <SettingsSectionShell className="settings-section-appearance">
      <header className="settings-section-header">
        <h2>Внешний вид</h2>
      </header>

      <div className="settings-info-card settings-hero-card">
        <img src={appearanceHeroIcon} alt="" aria-hidden="true" />
        <p>
          Настраивайте внешний вид интерфейса в соответствии со своими предпочтениями.
        </p>
      </div>

      <article className="settings-card settings-wallpaper-card">
        <div className="settings-background-row">
          <div className="settings-background-copy">
            <span className="settings-field-label">Используемый фон</span>
            <strong>{backgroundLabel}</strong>
          </div>
          <div className="settings-background-actions">
            <button type="button" className="settings-inline-button" onClick={onOpenBackgroundPicker}>
              Изменить фон
            </button>
            {settings.background.type !== 'default' ? (
              <button
                type="button"
                className="settings-inline-button"
                onClick={() => {
                  onChangeSettings((current) => ({
                    ...current,
                    background: { type: 'default' },
                    backgroundBlur: 0,
                    backgroundDim: 0,
                  }))
                }}
              >
                Сбросить
              </button>
            ) : null}
          </div>
        </div>
        {SHOW_DYNAMIC_WALLPAPER_CONTROL && settings.background.type === 'default' ? (
          <div className="settings-dynamic-background-toggle">
            <span>Динамический фон</span>
            <Switch
              checked={settings.dynamicBackground}
              onChange={() => onChangeSettings((current) => ({ ...current, dynamicBackground: !current.dynamicBackground }))}
              ariaLabel="Включить динамический фон"
            />
          </div>
        ) : null}

        <div className="settings-slider-row">
          <span className="settings-slider-label">Размытие фона</span>
          <span className="settings-slider-value">{previewBlur}%</span>
          <SettingsSlider
            ariaLabel="Размытие фона"
            min={0}
            max={100}
            value={previewBlur}
            onInteractionStart={onPreviewStart}
            onInteractionEnd={onPreviewEnd}
            onChange={(value) => {
              setPreviewBlur(value)
              onChangeSettings((current) => ({ ...current, backgroundBlur: value }))
            }}
          />
        </div>

        <div className="settings-slider-row">
          <span className="settings-slider-label">Затемнение фона</span>
          <span className="settings-slider-value">{previewDim}%</span>
          <SettingsSlider
            ariaLabel="Затемнение фона"
            min={0}
            max={100}
            value={previewDim}
            onInteractionStart={onPreviewStart}
            onInteractionEnd={onPreviewEnd}
            onChange={(value) => {
              setPreviewDim(value)
              onChangeSettings((current) => ({ ...current, backgroundDim: value }))
            }}
          />
        </div>
      </article>
      {SHOW_APPEARANCE_THEME_CONTROL ? (
      <article className="settings-card settings-theme-card">
        <h3>Оформление</h3>
        <div className="settings-theme-options" role="radiogroup" aria-label="Тема интерфейса">
          {THEME_OPTIONS.map((option) => {
            const isSelected = settings.appearanceTheme === option.value

            return (
              <button
                key={option.value}
                type="button"
                className={isSelected ? 'settings-theme-option is-selected' : 'settings-theme-option'}
                role="radio"
                aria-checked={isSelected}
                onClick={() => {
                  onChangeSettings((current) => ({ ...current, appearanceTheme: option.value }))
                }}
              >
                <img src={option.image} alt="" />
                <span>{option.label}</span>
              </button>
            )
          })}
        </div>
      </article>
      ) : null}

    </SettingsSectionShell>
  )
}

function SettingsSlider({
  ariaLabel,
  value,
  min,
  max,
  step = 1,
  onChange,
  onInteractionStart,
  onInteractionEnd,
}: SettingsSliderProps) {
  const sliderRef = useRef<HTMLDivElement | null>(null)
  const progress = clamp((value - min) / (max - min), 0, 1)

  function getValueFromPointer(clientX: number) {
    const rect = sliderRef.current?.getBoundingClientRect()

    if (!rect) {
      return value
    }

    const nextProgress = clamp((clientX - rect.left) / rect.width, 0, 1)
    return snapSliderValue(min + nextProgress * (max - min), min, max, step)
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    onInteractionStart?.()
    onChange(getValueFromPointer(event.clientX))
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return
    }

    onChange(getValueFromPointer(event.clientX))
  }

  function handleInteractionEnd() {
    onInteractionEnd?.()
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const delta = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -step : step

    if (event.key === 'Home') {
      event.preventDefault()
      onChange(min)
      return
    }

    if (event.key === 'End') {
      event.preventDefault()
      onChange(max)
      return
    }

    if (!['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'].includes(event.key)) {
      return
    }

    event.preventDefault()
    onChange(snapSliderValue(value + delta, min, max, step))
  }

  return (
    <div
      ref={sliderRef}
      className="settings-slider"
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      style={{ '--settings-slider-fill': `${progress * 100}%` } as CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handleInteractionEnd}
      onPointerCancel={handleInteractionEnd}
      onLostPointerCapture={handleInteractionEnd}
      onKeyDown={handleKeyDown}
    >
      <span className="settings-slider-fill" aria-hidden="true">
        <span className="settings-slider-thumb" />
      </span>
    </div>
  )
}

type SettingsSelectOption = { value: string; label: string }
function SettingsSelect({ id, value, options, onChange, compact = false }: { id: string; value: string; options: SettingsSelectOption[]; onChange: (value: string) => void; compact?: boolean }) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [position, setPosition] = useState<CSSProperties>({})
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const selected = Math.max(0, options.findIndex((option) => option.value === value))
  useEffect(() => {
    if (!open) return
    function updatePosition() {
      const rect = trigger.current?.getBoundingClientRect()
      if (!rect) return
      const below = window.innerHeight - rect.bottom - 12
      const above = rect.top - 12
      const upwards = below < 160 && above > below
      setPosition({ left: rect.left, width: rect.width, maxHeight: Math.max(60, Math.min(280, (upwards ? above : below) - 4)), ...(upwards ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }) })
    }
    function outside(event: PointerEvent) {
      const target = event.target as Node
      if (!trigger.current?.contains(target) && !menu.current?.contains(target)) setOpen(false)
    }
    updatePosition()
    document.addEventListener('pointerdown', outside)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('resize', updatePosition); window.removeEventListener('scroll', updatePosition, true) }
  }, [open])
  useEffect(() => { if (open) menu.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }) }, [open, active])
  function show() { setActive(selected); setOpen(true) }
  function keys(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); setOpen(false) }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (!open) show(); else setActive((index) => Math.max(0, Math.min(options.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))) }
    else if (open && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); onChange(options[active].value); setOpen(false) }
    else if (open && (event.key === 'Home' || event.key === 'End')) { event.preventDefault(); setActive(event.key === 'Home' ? 0 : options.length - 1) }
    else if (event.key === 'Tab') setOpen(false)
  }
  return <div className={compact ? 'settings-app-language-select' : 'settings-custom-select'}>
    <button ref={trigger} type="button" className="settings-language-trigger" aria-labelledby={`${id}-label ${id}-value`} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? `${id}-list` : undefined} onClick={() => open ? setOpen(false) : show()} onKeyDown={keys}>
      <span id={`${id}-value`}>{options[selected]?.label}</span><img src={selectArrow} alt="" aria-hidden="true" />
    </button>
    {open ? createPortal(<div ref={menu} id={`${id}-list`} className="settings-language-menu" style={position} role="listbox" aria-labelledby={`${id}-label`}>
      {options.map((option, index) => <button key={option.value} type="button" role="option" tabIndex={-1} aria-selected={value === option.value} data-active={index === active} onMouseMove={() => setActive(index)} onClick={() => { onChange(option.value); setOpen(false); trigger.current?.focus() }}><span>{option.label}</span>{value === option.value ? <span aria-hidden="true">✓</span> : null}</button>)}
    </div>, document.body) : null}
  </div>
}

function LanguageSection({ language, timeZone, onLanguageChange, onTimeZoneChange }: { language: 'ru' | 'en'; timeZone: string; onLanguageChange: (value: 'ru' | 'en') => void; onTimeZoneChange: (value: string) => void }) {
  const zones = useMemo(() => {
    const supported = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []
    return timeZone !== 'system' && !supported.includes(timeZone) ? [timeZone, ...supported] : supported
  }, [timeZone])
  const systemZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const options = useMemo(() => {
    const labels = zones.map((zone) => ({ zone, label: formatTimeZoneLabel(zone) }))
    const counts = new Map<string, number>()
    labels.forEach(({ label }) => counts.set(label, (counts.get(label) ?? 0) + 1))
    return labels.map(({ zone, label }) => ({ zone, label: (counts.get(label) ?? 0) > 1 ? `${label} — ${zone.replaceAll('_', ' ')}` : label }))
  }, [zones])
  return (
    <SettingsSectionShell className="settings-section-language">
      <header className="settings-section-header"><h2>Язык и время</h2></header>
      <div className="settings-info-card settings-hero-card">
        <img src={languageHeroIcon} alt="" aria-hidden="true" />
        <p>Настройте язык интерфейса и часовой пояс.</p>
      </div>
      <article className="settings-card settings-language-card">
        <div className="settings-language-row">
          <span id="settings-app-language-label" className="settings-language-label">Язык приложения</span>
          <SettingsSelect id="settings-app-language" value={language} compact options={[{ value: 'ru', label: 'Русский' }, { value: 'en', label: 'English' }]} onChange={(value) => onLanguageChange(value === 'en' ? 'en' : 'ru')} />
          <small>Перевод интерфейса на английский пока не завершён.</small>
        </div>
        <div className="settings-language-row">
          <span id="settings-time-zone-label" className="settings-language-label">Часовой пояс</span>
          <SettingsSelect id="settings-time-zone" value={timeZone} options={[{ value: 'system', label: `${formatTimeZoneLabel(systemZone)} · системный` }, ...options.map(({ zone, label }) => ({ value: zone, label }))]} onChange={onTimeZoneChange} />
        </div>
      </article>
    </SettingsSectionShell>
  )
}

function formatTimeZoneLabel(timeZone: string): string {
  try {
    const now = new Date()
    const offset = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
      .formatToParts(now).find((part) => part.type === 'timeZoneName')?.value ?? 'GMT'
    const location = new Intl.DateTimeFormat('ru-RU', { timeZone, timeZoneName: 'longGeneric' })
      .formatToParts(now).find((part) => part.type === 'timeZoneName')?.value
      ?.replace(/,\s*(стандартное|летнее) время$/i, '') ?? timeZone.replaceAll('_', ' ')
    return `${offset} (${location})`
  } catch {
    return timeZone.replaceAll('_', ' ')
  }
}

interface WeatherSectionProps {
  weatherLocation: string
  onChange: (value: string) => void
}

function WeatherSection({ weatherLocation, onChange }: WeatherSectionProps) {
  const [suggestions, setSuggestions] = useState<WeatherCitySuggestion[]>([])
  const [isLoadingSuggestions, setIsLoadingSuggestions] = useState(false)
  const [isSuggestionsOpen, setIsSuggestionsOpen] = useState(false)
  const searchTimeoutRef = useRef<number | null>(null)
  const isLocationFocusedRef = useRef(false)

  useEffect(() => {
    const query = weatherLocation.trim()

    if (searchTimeoutRef.current !== null) {
      window.clearTimeout(searchTimeoutRef.current)
      searchTimeoutRef.current = null
    }

    if (query.length < 2) {
      setSuggestions([])
      setIsLoadingSuggestions(false)
      setIsSuggestionsOpen(false)
      return
    }

    const controller = new AbortController()
    setIsLoadingSuggestions(true)

    searchTimeoutRef.current = window.setTimeout(() => {
      void searchWeatherCities(query, controller.signal)
        .then((nextSuggestions) => {
          const normalizedQuery = query.toLocaleLowerCase()
          const filteredSuggestions = nextSuggestions.filter(
            (entry) => entry.label.trim().toLocaleLowerCase() !== normalizedQuery,
          )

          setSuggestions(filteredSuggestions)
          setIsSuggestionsOpen(isLocationFocusedRef.current && filteredSuggestions.length > 0)
        })
        .catch(() => {
          setSuggestions([])
          setIsSuggestionsOpen(false)
        })
        .finally(() => {
          setIsLoadingSuggestions(false)
        })
    }, 220)

    return () => {
      controller.abort()
      if (searchTimeoutRef.current !== null) {
        window.clearTimeout(searchTimeoutRef.current)
        searchTimeoutRef.current = null
      }
    }
  }, [weatherLocation])

  function handleLocationKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Escape') {
      return
    }

    event.preventDefault()
    setIsSuggestionsOpen(false)
    event.currentTarget.blur()
  }

  return (
    <SettingsSectionShell className="settings-section-weather">
      <header className="settings-section-header">
        <h2>Погода</h2>
      </header>

      <div className="settings-info-card settings-hero-card">
        <img src={weatherHeroIcon} alt="" aria-hidden="true" />
        <p>Следите за актуальной погодой и температурой прямо на стартовом экране.</p>
      </div>

      <article className="settings-card">
        <label className="settings-input-block" htmlFor="settings-weather-location">
          <span className="settings-weather-label">Местоположение</span>
          <div className="settings-city-field">
            <input
              id="settings-weather-location"
              className="settings-text-input"
              type="text"
              value={weatherLocation}
              placeholder="Например: Москва"
              onChange={(event) => onChange(event.target.value)}
              onFocus={() => {
                isLocationFocusedRef.current = true
                setIsSuggestionsOpen(suggestions.length > 0)
              }}
              onBlur={() => {
                isLocationFocusedRef.current = false
                window.setTimeout(() => setIsSuggestionsOpen(false), 120)
              }}
              onKeyDown={handleLocationKeyDown}
              autoComplete="off"
            />
            {isSuggestionsOpen ? (
              <div className="settings-city-suggestions" role="listbox" aria-label="Варианты города">
                {suggestions.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className="settings-city-suggestion"
                    onClick={() => {
                      onChange(entry.label)
                      setSuggestions([])
                      setIsSuggestionsOpen(false)
                    }}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            ) : null}
            {isLoadingSuggestions ? <span className="settings-city-loading">Поиск...</span> : null}
          </div>
        </label>
      </article>

    </SettingsSectionShell>
  )
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

async function waitForNativeUpdateCheckToFinish(shouldCancel: () => boolean) {
  const startedAt = Date.now()

  while (!shouldCancel() && Date.now() - startedAt < UPDATE_CHECK_STATUS_TIMEOUT_MS) {
    await delay(UPDATE_CHECK_STATUS_POLL_INTERVAL_MS)

    if (shouldCancel()) {
      return
    }

    const status = await requestNativeUpdateStatus()

    if (!status.checking) {
      return
    }
  }
}

interface UpdatesSectionProps {
  settings: AppSettings
  onChangeSettings: (updater: (current: AppSettings) => AppSettings) => void
  availableVersion: string
  isChecking: boolean
  onCheckNow: () => Promise<void>
}

function UpdatesSection({ settings, onChangeSettings, availableVersion, isChecking, onCheckNow }: UpdatesSectionProps) {
  const [currentRelease] = useState(() => {
    const release = getStoredCurrentReleaseDetails()
    return release?.version === APP_VERSION ? release : null
  })
  const bundledNotes = WHATS_NEW_OUTRO_PAGE.type === 'outro' && WHATS_NEW_OUTRO_PAGE.outro.version === APP_VERSION
    ? WHATS_NEW_OUTRO_PAGE.outro.messages : []
  const releaseNotes = currentRelease?.releaseNotes.length ? currentRelease.releaseNotes : bundledNotes

  return (
    <SettingsSectionShell className="settings-section-updates">
      <header className="settings-section-header">
        <h2>О программе</h2>
      </header>

      <div className="settings-info-card settings-hero-card settings-updates-hero-card">
        <img src={updateHeroIcon} alt="" aria-hidden="true" />
        <p>Узнавайте о новых версиях, просматривайте список изменений и поддерживайте приложение в актуальном состоянии.</p>
      </div>

      <div className="settings-updates-stack">
        <article className="settings-card settings-update-card">
          <div className="settings-update-card-main">
            <div className="settings-update-copy">
              <span>{availableVersion ? <><img className="settings-update-status-icon-asset" src={updateStatusIcon} alt="" />Доступна новая версия</> : 'Установленная версия'}</span>
              <strong>Launey {availableVersion || APP_VERSION}</strong>
            </div>

            <button
              type="button"
              className={
                isChecking
                  ? 'settings-inline-button settings-update-check-button is-checking'
                  : availableVersion ? 'settings-inline-button settings-update-check-button is-available' : 'settings-inline-button settings-update-check-button'
              }
              disabled={isChecking}
              onClick={() => void onCheckNow()}
              aria-label={isChecking ? 'Поиск обновлений' : availableVersion ? 'Установить обновление' : 'Проверить обновления'}
            >
              {availableVersion ? <img src={updateDownloadIcon} alt="" /> : <ArrowsClockwise size={14} weight="bold" aria-hidden="true" />}
              <span>{isChecking ? 'Поиск обновлений' : availableVersion ? 'Установить' : 'Проверить сейчас'}</span>
            </button>
          </div>

          {availableVersion ? <div className="settings-current-version">Текущая версия: {APP_VERSION}</div> : null}
          <div className="settings-update-divider" />

          <div className="frame-toggle-row settings-update-toggle">
            <span>Проверять обновления при открытии</span>
            <Switch
              checked={settings.checkUpdatesOnOpen}
              onChange={() =>
                onChangeSettings((current) => ({
                  ...current,
                  checkUpdatesOnOpen: !current.checkUpdatesOnOpen,
                }))
              }
              ariaLabel="Проверять обновления при открытии"
            />
          </div>
        </article>

        <article className="settings-card settings-release-list">
          <h3>Изменения в версии {APP_VERSION}:</h3>
          {releaseNotes.length ? (
            <ul tabIndex={0} aria-label="Список изменений">{releaseNotes.map((note, index) => <li key={`${index}-${note}`}>{note}</li>)}</ul>
          ) : (
            <p>Список изменений пока недоступен.</p>
          )}
        </article>
      </div>
    </SettingsSectionShell>
  )
}

function ReleaseNotesModal({
  release,
  onClose,
  onNotify,
  onNotifySuccess,
  shouldReduceMotion,
}: {
  release: UpdateRelease
  onClose: () => void
  onNotify: (type: 'warning' | 'error', text: string) => void
  onNotifySuccess: (text: string) => void
  shouldReduceMotion: boolean
}) {
  function handleInstall() {
    if (!release.downloadUrl) {
      return
    }

    try {
      downloadUpdateAsset(release)
      onNotifySuccess('Началось скачивание обновления')
      onClose()
    } catch (error) {
      console.error('[updates] download failed', error)
      onNotify('error', 'Не удалось скачать обновление')
    }
  }

  function handleBackdropPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onClose()
    }
  }

  return (
    <motion.div
      className="modal-backdrop modal-backdrop-strong"
      role="presentation"
      {...getModalBackdropAnimation(shouldReduceMotion)}
      transition={{ duration: shouldReduceMotion ? 0.14 : 0.24, ease: MODAL_EASE }}
      onPointerDown={handleBackdropPointerDown}
    >
      <UpdateReleaseModalSurface
        release={release}
        onClose={onClose}
        actions={{
          secondaryLabel: 'Установить позже',
          onSecondary: onClose,
          primaryLabel: 'Установить сейчас',
          onPrimary: handleInstall,
          primaryDisabled: !release.downloadUrl,
        }}
      />
    </motion.div>
  )
}

function getBackgroundLabel(background: SpaceBackground) {
  if (background.type === 'default') {
    return 'Системный фон'
  }

  if (background.type === 'local-image' || background.type === 'local-video') {
    return getReadableLocalBackgroundName(background) || 'name....file'
  }

  return getReadableFileName(background.value) || background.value
}

function getReadableLocalBackgroundName(background: Extract<SpaceBackground, { type: 'local-image' | 'local-video' }>) {
  if (background.fileName && background.fileName.trim()) {
    return getReadableFileName(background.fileName.trim())
  }

  if (!background.value.startsWith('data:')) {
    return getReadableFileName(background.value)
  }

  const match = background.value.match(/^data:([^;,]+)[;,]/i)
  const mimeType = match?.[1]?.toLowerCase() ?? ''
  const extension = mimeTypeToExtension(mimeType)

  return `name....${extension}`
}

function getReadableFileName(value: string) {
  if (!value) {
    return ''
  }

  let fileName = ''

  try {
    const parsedUrl = new URL(value)
    fileName = decodeURIComponent(parsedUrl.pathname.split('/').filter(Boolean).pop() ?? '')
  } catch {
    fileName = value
  }

  if (!fileName) {
    return ''
  }

  const dotIndex = fileName.lastIndexOf('.')
  if (dotIndex <= 0 || dotIndex === fileName.length - 1) {
    return fileName.length > 24 ? `${fileName.slice(0, 24)}...` : fileName
  }

  const ext = fileName.slice(dotIndex + 1)
  const base = fileName.slice(0, dotIndex)
  const shortBase = base.length > 12 ? `${base.slice(0, 12)}...` : base

  return `${shortBase}.${ext}`
}

function mimeTypeToExtension(mimeType: string) {
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return 'jpg'
  }

  if (mimeType === 'image/png') {
    return 'png'
  }

  if (mimeType === 'image/webp') {
    return 'webp'
  }

  if (mimeType === 'image/gif') {
    return 'gif'
  }

  if (mimeType === 'image/svg+xml') {
    return 'svg'
  }

  if (mimeType === 'video/mp4') {
    return 'mp4'
  }

  if (mimeType === 'video/webm') {
    return 'webm'
  }

  if (mimeType === 'video/quicktime') {
    return 'mov'
  }

  return 'file'
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function snapSliderValue(value: number, min: number, max: number, step: number) {
  const decimals = getStepDecimals(step)
  const steppedValue = min + Math.round((value - min) / step) * step
  return Number(clamp(steppedValue, min, max).toFixed(decimals))
}

function getStepDecimals(step: number) {
  const decimalPart = step.toString().split('.')[1]
  return decimalPart?.length ?? 0
}
