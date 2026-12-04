import { getBrandContext } from '../../lib/brandIcons'
import { collectRemoteBrandIcons } from '../../lib/brandSearch'
import { searchLocalBrandIcons } from '../../lib/localBrandIcons'
import { type ChangeEvent, type FormEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowsClockwise, CaretLeft, CaretRight, Check, Eyedropper, Globe, ImageSquare, Link, X } from '@phosphor-icons/react'
import { cacheRemoteIcon, isCachedIconPath, isStoredIconPath } from '../../lib/iconApi'
import { markAddLinkOnboardingSeen, shouldShowAddLinkOnboarding } from '../../lib/onboardingState'
import type { IconCustomization } from '../../types/space'
import { normalizeIconCustomization } from '../../lib/iconCustomization'
import { CustomizableIcon } from '../ui/CustomizableIcon'
import { LauneyLabsModal, LauneyLabsSlider } from './LauneyLabsModal'
import { hexToPalettePoint, palettePointToHex, parseColorValue, formatColorValue, type LauneyLabsColorFormat } from './labsColor'
import { Switch } from '../ui/Switch'
import { ModalPortal } from './ModalPortal'
import onboardingMusic from '../../assets/add-link-onboarding/music.png'
import onboardingPodcast from '../../assets/add-link-onboarding/podcast.png'
import onboardingTable from '../../assets/add-link-onboarding/table.png'
import onboardingTranslate from '../../assets/add-link-onboarding/translate.png'
import onboardingWeather from '../../assets/add-link-onboarding/weather.png'
import onboardingPlaceholder from '../../assets/add-link-onboarding/placeholder-figma.png'
import onboardingSiri from '../../assets/add-link-onboarding/siri.png'
import {
  MODAL_DURATION,
  MODAL_EASE,
  getCenteredModalAnimation,
  getModalBackdropAnimation,
} from './modalMotion'
import './AddUrlModal.css'

export interface AddUrlPayload {
  title: string
  url: string
  icon?: string
  iconFile?: File
  iconSource?: 'appstore' | 'site' | 'generated' | 'custom'
  appStoreBundleId?: string
  iconCustomization?: IconCustomization
  addFrame: boolean
}

interface AddUrlModalProps {
  isOpen: boolean
  mode?: 'add' | 'edit'
  initialValue?: AddUrlPayload
  onClose: () => void
  onSave: (payload: AddUrlPayload) => void | Promise<void>
}

export function AddUrlModal({
  isOpen,
  mode = 'add',
  initialValue,
  onClose,
  onSave,
}: AddUrlModalProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const [glassLayout, setGlassLayout] = useState({ width: 400, height: mode === 'edit' ? 657 : 560, shift: 0 })
  const [colorGlass, setColorGlass] = useState<{ x: number; y: number; width: number; height: number } | null>(null)

  return (
    <ModalPortal>
      <div className={`add-link-glass-prewarm${isOpen ? ' is-visible' : ''}`} style={{ width: glassLayout.width, height: glassLayout.height, marginLeft: -glassLayout.shift }} aria-hidden="true" />
      <div className={`add-link-color-glass-prewarm${isOpen && colorGlass ? ' is-visible' : ''}`} style={colorGlass ? { left: colorGlass.x, top: colorGlass.y, width: colorGlass.width, height: colorGlass.height } : undefined} aria-hidden="true" />
      <AnimatePresence>
        {isOpen ? <motion.div className="modal-backdrop persistent-modal-backdrop modal-independent-dimmer" aria-hidden="true" {...getModalBackdropAnimation(shouldReduceMotion)} transition={{ duration: shouldReduceMotion ? 0.14 : 0.24, ease: MODAL_EASE }} /> : null}
      </AnimatePresence>
      <AnimatePresence>
        {isOpen ? (
          <AddUrlModalForm
            key={`${mode}-${initialValue?.url ?? 'empty'}`}
            mode={mode}
            initialValue={initialValue}
            onClose={onClose}
            onSave={onSave}
            shouldReduceMotion={shouldReduceMotion}
            onGlassLayout={setGlassLayout}
            onColorGlass={setColorGlass}
          />
        ) : null}
      </AnimatePresence>
    </ModalPortal>
  )
}

interface AddUrlModalFormProps {
  mode: 'add' | 'edit'
  initialValue?: AddUrlPayload
  onClose: () => void
  onSave: (payload: AddUrlPayload) => void | Promise<void>
  shouldReduceMotion: boolean
  onGlassLayout: (layout: { width: number; height: number; shift: number }) => void
  onColorGlass: (layout: { x: number; y: number; width: number; height: number } | null) => void
}

type IconStatus = 'idle' | 'loading' | 'ready' | 'error'
type AddLinkOnboardingStep = 'intro' | 'details' | 'searching' | 'results'
type IconResultSource = 'appstore' | 'custom'

interface CandidateTooltip {
  label: string
  x: number
  y: number
}

interface AppStoreIconResult {
  iconUrl: string
  score: number
  title?: string
  matchedName?: string
  bundleId?: string
}

interface AppStoreSearchPayload {
  ok: boolean
  results?: AppStoreIconResult[]
}

interface WebIconSearchResult {
  icons: string[]
  names: Record<string, string>
}

function AddUrlModalForm({
  mode,
  initialValue,
  onClose,
  onSave,
  shouldReduceMotion,
  onGlassLayout,
  onColorGlass,
}: AddUrlModalFormProps) {
  const titleId = useId()
  const [title, setTitle] = useState(initialValue?.title ?? '')
  const [url, setUrl] = useState(initialValue?.url ?? '')
  const [icon, setIcon] = useState<string | undefined>(initialValue?.icon)
  const [iconFile, setIconFile] = useState<File | undefined>()
  const [previewSrc, setPreviewSrc] = useState<string | undefined>(getInitialPreviewSrc(initialValue?.icon))
  const [iconCustomization, setIconCustomization] = useState<IconCustomization | undefined>(() =>
    initialValue?.iconCustomization ? normalizeIconCustomization(initialValue.iconCustomization) : undefined,
  )
  const [colorPicker, setColorPicker] = useState<{ color: string; x: number; y: number; point: { x: number; y: number } } | null>(null)
  const [colorLayoutShift, setColorLayoutShift] = useState(0)
  const [colorFormat, setColorFormat] = useState<LauneyLabsColorFormat>('hex')
  const [colorInput, setColorInput] = useState('')
  const [eyedropperError, setEyedropperError] = useState('')
  const flowRef = useRef<HTMLElement>(null)
  const colorPopoverRef = useRef<HTMLElement>(null)
  const [addFrame, setAddFrame] = useState(initialValue?.addFrame ?? false)
  const [isSaving, setIsSaving] = useState(false)
  const [isLauneyLabsOpen, setIsLauneyLabsOpen] = useState(false)
  const [iconSource, setIconSource] = useState<AddUrlPayload['iconSource']>(initialValue?.iconSource)
  const [appStoreBundleId, setAppStoreBundleId] = useState(initialValue?.appStoreBundleId)
  const [iconStatus, setIconStatus] = useState<IconStatus>(initialValue?.icon ? 'ready' : 'idle')
  const [onboardingStep, setOnboardingStep] = useState<AddLinkOnboardingStep>(() =>
    mode === 'add' && shouldShowAddLinkOnboarding() ? 'intro' : mode === 'add' ? 'details' : 'results',
  )
  const [searchCycle, setSearchCycle] = useState(0)
  const [isSearchContentVisible, setIsSearchContentVisible] = useState(false)
  const [resultSource, setResultSource] = useState<IconResultSource>('appstore')
  // -1 means that no alternative has been explicitly selected yet. The saved
  // icon remains the current, blue-marked item until the user clicks another.
  const [selectedResultIndex, setSelectedResultIndex] = useState(-1)
  // Exists only while a user-picked custom icon is being edited. Subsequent
  // choices from search replace this first, blue current-card in the draft.
  const [draftCurrentResultIcon, setDraftCurrentResultIcon] = useState<string | undefined>()
  const [resultQuery, setResultQuery] = useState({ title: initialValue?.title.trim() ?? '', url: initialValue?.url.trim() ?? '' })
  const [resultCandidates, setResultCandidates] = useState<string[]>([])
  const [webCandidates, setWebCandidates] = useState<string[]>([])
  const [isWebCandidatesLoading, setIsWebCandidatesLoading] = useState(false)
  const [candidateBundleIds, setCandidateBundleIds] = useState<Record<string, string>>({})
  const [candidateNames, setCandidateNames] = useState<Record<string, string>>({})
  const [candidateTooltip, setCandidateTooltip] = useState<CandidateTooltip | null>(null)
  const [isAppStoreCandidatesLoading, setIsAppStoreCandidatesLoading] = useState(mode === 'edit')
  const [canScrollCandidatesLeft, setCanScrollCandidatesLeft] = useState(false)
  const [canScrollCandidatesRight, setCanScrollCandidatesRight] = useState(true)
  const candidateScrollRef = useRef<HTMLDivElement>(null)
  const customIconInputRef = useRef<HTMLInputElement>(null)
  const iconResolveJobIdRef = useRef(0)
  const autoIconRequestIdRef = useRef(0)
  const lastAutoResolvedIconKeyRef = useRef(normalizeAppStoreQuery(buildIconSearchQuery(initialValue?.title ?? '', initialValue?.url ?? '')))
  const isTitleManuallyEditedRef = useRef(mode === 'edit' || Boolean(initialValue?.title))

  const canSave = title.trim().length > 0 && url.trim().length > 0 && !isSaving && iconStatus !== 'loading'
  const canStartIconSearch = title.trim().length > 0 && Boolean(getSearchableHttpUrl(url))
  const isIconPickerDisabled = title.trim().length === 0
  const appStoreCandidates = resultCandidates
  const sourceCandidates = Array.from(new Set([...appStoreCandidates, ...webCandidates]))
  // Usually the blue "current" card is frozen to the icon that was saved when
  // this edit session opened. A custom-icon draft owns that first card instead:
  // every later App Store/web click replaces it until the user saves.
  const currentResultIcon = draftCurrentResultIcon ?? (mode === 'edit'
      ? getInitialPreviewSrc(initialValue?.icon) ?? initialValue?.icon
      : undefined)
  const displayedCandidates = currentResultIcon
    ? [currentResultIcon, ...sourceCandidates.filter((candidate) => candidate !== currentResultIcon)]
    : sourceCandidates
  const selectedResultIcon =
    (resultSource === 'custom' && iconSource === 'custom' ? previewSrc : undefined) ??
    displayedCandidates[selectedResultIndex] ??
    (iconSource === 'custom' ? previewSrc : undefined) ??
    currentResultIcon ??
    sourceCandidates[0] ??
    previewSrc ??
    onboardingPlaceholder
  const showWebControls = true
  const webCustomization = normalizeIconCustomization(iconCustomization)
  const previewCustomization = colorPicker ? { ...webCustomization, backgroundColor: colorPicker.color } : webCustomization
  const isColorPickerOpen = colorPicker !== null
  const isNewSearchReady = title.trim() !== resultQuery.title || url.trim() !== resultQuery.url
  const iconPreviewLabelSize = title.trim().length > 22 ? ' is-compact' : ''
  const resultTitleFontSize = Math.max(9, 15 - Math.max(0, Array.from(title.trim()).length - 10) * 0.45)

  useLayoutEffect(() => {
    const flow = flowRef.current
    if (!flow) return
    const measure = () => onGlassLayout({ width: flow.offsetWidth, height: flow.offsetHeight, shift: isColorPickerOpen ? colorLayoutShift : 0 })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(flow)
    return () => observer.disconnect()
  }, [onGlassLayout, isColorPickerOpen, colorLayoutShift, isLauneyLabsOpen])

  useLayoutEffect(() => {
    if (!isColorPickerOpen) { onColorGlass(null); return }
    const updatePosition = () => {
      const anchor = flowRef.current?.getBoundingClientRect()
      const popover = colorPopoverRef.current?.getBoundingClientRect()
      if (!anchor || !popover) return
      const margin = 8
      const gap = 12
      const maxLeft = Math.max(margin, window.innerWidth - popover.width - margin)
      const centeredLeft = (window.innerWidth - anchor.width) / 2
      const shift = window.innerWidth >= 560
        ? Math.max(0, centeredLeft + anchor.width + gap + popover.width + margin - window.innerWidth)
        : 0
      const x = window.innerWidth >= 560
        ? centeredLeft - shift + anchor.width + gap
        : Math.max(margin, Math.min(maxLeft, centeredLeft + (anchor.width - popover.width) / 2))
      const y = Math.max(margin, Math.min(window.innerHeight - popover.height - margin, anchor.top + 60))
      setColorLayoutShift(shift)
      onColorGlass({ x, y, width: popover.width, height: popover.height })
      setColorPicker((current) => current && (current.x !== x || current.y !== y) ? { ...current, x, y } : current)
    }
    updatePosition()
    const observer = new ResizeObserver(updatePosition)
    if (flowRef.current) observer.observe(flowRef.current)
    if (colorPopoverRef.current) observer.observe(colorPopoverRef.current)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [isColorPickerOpen, onColorGlass])

  const showCandidateTooltip = (element: HTMLButtonElement, label: string) => {
    const bounds = element.getBoundingClientRect()
    setCandidateTooltip({
      label,
      x: Math.max(112, Math.min(window.innerWidth - 112, bounds.left + bounds.width / 2)),
      y: bounds.bottom + 7,
    })
  }

  useEffect(() => {
    return () => {
      if (previewSrc?.startsWith('blob:')) {
        URL.revokeObjectURL(previewSrc)
      }
    }
  }, [previewSrc])

  useEffect(() => {
    if (mode === 'add' && onboardingStep === 'intro') {
      markAddLinkOnboardingSeen()
    }
  }, [mode, onboardingStep])

  useEffect(() => {
    // The result screen refreshes its App Store candidates in the dedicated
    // effect below; this one only resolves the large preview while editing.
    if (onboardingStep === 'results') {
      return
    }

    const searchQuery = buildIconSearchQuery(title, url)
    const iconLookupKey = normalizeAppStoreQuery(searchQuery)

    if (!searchQuery || !iconLookupKey) {
      // Keep the current icon while the title is temporarily empty.
      return
    }

    if (iconLookupKey === lastAutoResolvedIconKeyRef.current) {
      return
    }

    autoIconRequestIdRef.current += 1
    iconResolveJobIdRef.current += 1
    const requestId = autoIconRequestIdRef.current
    const controller = new AbortController()
    const delayMs = 800


    const timeoutId = window.setTimeout(() => {
      lastAutoResolvedIconKeyRef.current = iconLookupKey
      setIcon(undefined)
      setIconFile(undefined)
      setPreviewSrc(undefined)
      setIconSource(undefined)
      setAppStoreBundleId(undefined)
      setIconCustomization(undefined)
      setAddFrame(false)
      setIconStatus('loading')


      void resolveAutomaticIcon(searchQuery, controller.signal)
        .then(async (result) => {
          if (controller.signal.aborted || autoIconRequestIdRef.current !== requestId) {
            return
          }

          if (!result) {
            setIconStatus('idle')
            return
          }


          setIcon(result.iconUrl)
          setIconFile(undefined)
          setPreviewSrc(result.iconUrl)
          setIconSource(result.iconSource)
          setAppStoreBundleId(result.bundleId)
          setIconCustomization(undefined)
          setAddFrame(false)
          setIconStatus('ready')

          const cacheJobId = ++iconResolveJobIdRef.current

          try {
            const localIcon = await ensureLocalReadyIcon(result.iconUrl)
            if (
              controller.signal.aborted ||
              autoIconRequestIdRef.current !== requestId ||
              iconResolveJobIdRef.current !== cacheJobId
            ) {
              return
            }

            setIcon(localIcon)
            setPreviewSrc(localIcon)
          } catch (error) {
            // The remote preview remains usable if local caching fails.
          }
        })
        .catch((error: unknown) => {
          if (
            controller.signal.aborted ||
            autoIconRequestIdRef.current !== requestId ||
            (error instanceof DOMException && error.name === 'AbortError')
          ) {
            return
          }

          setIconStatus('idle')
        })
    }, delayMs)

    return () => {
      window.clearTimeout(timeoutId)
      controller.abort()
    }
  }, [mode, onboardingStep, title, url])

  useEffect(() => {
    if (onboardingStep !== 'results' || !title.trim() || (title.trim() === resultQuery.title && url.trim() === resultQuery.url)) {
      return
    }

    const controller = new AbortController()
    const timeoutId = window.setTimeout(() => {
      setResultSource('appstore')
      setIsAppStoreCandidatesLoading(true)
      setIsWebCandidatesLoading(true)
      // A query change must invalidate both sources. Keeping the old web
      // candidates made the "В сети" tab keep showing the previous site.
      setResultCandidates([])
      setWebCandidates([])
      setCandidateNames({})
      void Promise.all([
        searchAppStoreIconResults(buildIconSearchQuery(title, url), controller.signal),
        searchWebIconCandidates(title, url, controller.signal),
      ]).then(([results, networkResults]) => {
        if (controller.signal.aborted) return
        const icons = results.map((result) => result.iconUrl)
        setCandidateBundleIds(getCandidateBundleIds(results))
        setCandidateNames({ ...getCandidateNames(results), ...networkResults.names })
        setResultCandidates(icons)
        setWebCandidates(networkResults.icons)
        setSelectedResultIndex(-1)
        setResultQuery({ title: title.trim(), url: url.trim() })
        setIsAppStoreCandidatesLoading(false)
        setIsWebCandidatesLoading(false)
      }).catch(() => {
        if (!controller.signal.aborted) {
          setIsAppStoreCandidatesLoading(false)
          setIsWebCandidatesLoading(false)
        }
      })
    }, 800)

    return () => {
      window.clearTimeout(timeoutId)
      controller.abort()
    }
  }, [mode, onboardingStep, previewSrc, resultQuery.title, title, url])

  function resetForm() {
    isTitleManuallyEditedRef.current = false
    setTitle('')
    setUrl('')
    setIcon(undefined)
    setIconFile(undefined)
    if (previewSrc?.startsWith('blob:')) {
      URL.revokeObjectURL(previewSrc)
    }
    setPreviewSrc(undefined)
    setIsLauneyLabsOpen(false)
    setIconCustomization(undefined)
    setAddFrame(false)
    setIconStatus('idle')
    setOnboardingStep(mode === 'add' && shouldShowAddLinkOnboarding() ? 'intro' : mode === 'add' ? 'details' : 'results')
    setIsSearchContentVisible(false)
    setResultSource('appstore')
    setSelectedResultIndex(-1)
    setDraftCurrentResultIcon(undefined)
    setResultCandidates([])
  }

  function handleClose() {
    onClose()
  }

  function handleStartOnboarding() {
    setOnboardingStep('details')
  }

  function handleStartIconSearch() {
    if (!canStartIconSearch) {
      return
    }

    setSearchCycle(0)
    setIsSearchContentVisible(false)
    setOnboardingStep('searching')

    // Give the browser one paint with the search layer hidden. The next frame can
    // then interpolate the blur/opacity instead of replacing the form abruptly.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => setIsSearchContentVisible(true))
    })
  }

  function handleStartNewSearch() {
    handleStartIconSearch()
  }

  function handleResultIconSelect(nextIndex: number) {
    setColorPicker(null)
    if (currentResultIcon && nextIndex === 0) {
      setSelectedResultIndex(0)
      if (!draftCurrentResultIcon && initialValue) {
        setIcon(initialValue.icon)
        setIconFile(undefined)
        setPreviewSrc(getInitialPreviewSrc(initialValue.icon))
        setIconSource(initialValue.iconSource)
        setAppStoreBundleId(initialValue.appStoreBundleId)
        setIconCustomization(initialValue.iconCustomization)
        setAddFrame(initialValue.addFrame)
        setIconStatus(initialValue.icon ? 'ready' : 'idle')
      }
      return
    }

    const nextIcon = displayedCandidates[nextIndex]
    if (!nextIcon) {
      return
    }

    if (draftCurrentResultIcon) {
      setDraftCurrentResultIcon(nextIcon)
      setSelectedResultIndex(-1)
    } else {
      setSelectedResultIndex(nextIndex)
    }
    setIcon(nextIcon)
    setIconFile(undefined)
    setPreviewSrc(nextIcon)
    const isWebIcon = webCandidates.includes(nextIcon) && !appStoreCandidates.includes(nextIcon)
    setIconSource(isWebIcon ? 'site' : 'appstore')
    setAppStoreBundleId(isWebIcon ? undefined : candidateBundleIds[nextIcon])
    setIconCustomization(undefined)
    setAddFrame(false)
    setIconStatus('ready')
  }

  function handleResultSourceChange(nextSource: IconResultSource) {
    setColorPicker(null)
    setResultSource(nextSource)
  }

  function updateCandidateScrollButtons() {
    const viewport = candidateScrollRef.current
    if (!viewport) {
      return
    }

    setCanScrollCandidatesLeft(viewport.scrollLeft > 2)
    setCanScrollCandidatesRight(viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 2)
  }

  function scrollCandidates(direction: 'back' | 'forward') {
    candidateScrollRef.current?.scrollBy({ left: direction === 'forward' ? 220 : -220, behavior: 'smooth' })
  }

  useEffect(() => {
    if (onboardingStep !== 'searching' || shouldReduceMotion) {
      return
    }

    const intervalId = window.setInterval(() => {
      setSearchCycle((currentCycle) => currentCycle + 1)
    }, 1800)

    return () => window.clearInterval(intervalId)
  }, [onboardingStep, shouldReduceMotion])

  useEffect(() => {
    if (onboardingStep !== 'searching') {
      return
    }

    const controller = new AbortController()
    const appStoreCandidatesPromise = searchAppStoreIconResults(buildIconSearchQuery(title, url), controller.signal)
    const webCandidatesPromise = searchWebIconCandidates(title, url, controller.signal)

    const resultTimeout = window.setTimeout(() => {
      void Promise.all([appStoreCandidatesPromise, webCandidatesPromise]).then(([appStoreResults, networkResults]) => {
        if (controller.signal.aborted) {
          return
        }

        setResultCandidates(appStoreResults.map((result) => result.iconUrl))
        setWebCandidates(networkResults.icons)
        setCandidateNames((current) => ({
          ...current,
          ...getCandidateNames(appStoreResults),
          ...networkResults.names,
        }))
        setCandidateBundleIds(getCandidateBundleIds(appStoreResults))
        setResultQuery({ title: title.trim(), url: url.trim() })
        const firstIcon = appStoreResults[0]?.iconUrl ?? networkResults.icons[0]
        setResultSource('appstore')
        setSelectedResultIndex(firstIcon ? 0 : -1)
        if (firstIcon) {
          const isWebIcon = appStoreResults.length === 0
          setIcon(firstIcon)
          setIconFile(undefined)
          setPreviewSrc(firstIcon)
          setIconSource(isWebIcon ? 'site' : 'appstore')
          setAppStoreBundleId(isWebIcon ? undefined : appStoreResults[0]?.bundleId)
          setIconCustomization(undefined)
          setAddFrame(false)
          setIconStatus('ready')
        }
        setIsSearchContentVisible(false)
        setOnboardingStep('results')
      }).catch(() => {
        if (!controller.signal.aborted) {
          setResultCandidates([])
          setResultQuery({ title: title.trim(), url: url.trim() })
          setResultSource('appstore')
          setSelectedResultIndex(-1)
          setIsSearchContentVisible(false)
          setOnboardingStep('results')
        }
      })
    }, shouldReduceMotion ? 700 : 3000)

    return () => {
      window.clearTimeout(resultTimeout)
      controller.abort()
    }
  }, [onboardingStep, shouldReduceMotion, title, url])

  useEffect(() => {
    if (onboardingStep !== 'results') {
      return
    }

    const frame = window.requestAnimationFrame(updateCandidateScrollButtons)
    return () => window.cancelAnimationFrame(frame)
  }, [onboardingStep, resultSource, displayedCandidates.length, isAppStoreCandidatesLoading, isWebCandidatesLoading])

  useEffect(() => {
    if (mode !== 'edit' || onboardingStep !== 'results' || !title.trim() ||
        title.trim() !== initialValue?.title.trim() || url.trim() !== initialValue?.url.trim()) {
      return
    }

    const controller = new AbortController()
    setIsAppStoreCandidatesLoading(true)
    setIsWebCandidatesLoading(true)

    // Keep the saved icon selected while the two independent sources load.
    void searchAppStoreIconResults(buildIconSearchQuery(title, url), controller.signal).then((results) => {
      if (controller.signal.aborted) {
        return
      }

      const candidates = results.map((result) => result.iconUrl)
      setCandidateBundleIds(getCandidateBundleIds(results))
      setCandidateNames((current) => ({ ...current, ...getCandidateNames(results) }))
      setResultCandidates((currentCandidates) => Array.from(new Set([
        ...currentCandidates,
        ...candidates,
      ])))
      setIsAppStoreCandidatesLoading(false)
    }).catch(() => {
      if (!controller.signal.aborted) {
        setIsAppStoreCandidatesLoading(false)
      }
    })

    void searchWebIconCandidates(title, url, controller.signal).then((results) => {
      if (controller.signal.aborted) return
      setWebCandidates(results.icons)
      setCandidateNames((current) => ({ ...current, ...results.names }))
      setIsWebCandidatesLoading(false)
    }).catch(() => {
      if (!controller.signal.aborted) setIsWebCandidatesLoading(false)
    })

    return () => controller.abort()
  }, [mode, onboardingStep, title, url, initialValue?.title, initialValue?.url])

  function handleTitleChange(nextTitle: string) {
    isTitleManuallyEditedRef.current = true
    setTitle(nextTitle)
  }

  function handleUrlChange(nextUrl: string) {
    setUrl(nextUrl)

    if (!isTitleManuallyEditedRef.current) {
      setTitle(getSiteNameFromUrl(nextUrl))
    }
  }

  function handleCustomIconFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Permit choosing the same file again after replacing it.
    event.target.value = ''

    if (!file) {
      return
    }

    void handleIconSettingsSave({ iconFile: file, iconSource: 'custom' })
  }

  async function handleSubmit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()

    if (!canSave) {
      return
    }

    try {
      setIsSaving(true)
      await onSave({
        title: title.trim(),
        url: url.trim(),
        icon,
        iconFile,
        iconSource,
        appStoreBundleId: iconSource === 'appstore' ? appStoreBundleId : undefined,
        iconCustomization,
        addFrame,
      })
      resetForm()
    } catch {
      // Ошибка уже показана в родительском компоненте.
    } finally {
      setIsSaving(false)
    }
  }

  async function handleIconSettingsSave(nextValue: {
    iconUrl?: string
    iconFile?: File
    previewSrc?: string
    iconSource?: AddUrlPayload['iconSource']
  }) {
    if (previewSrc?.startsWith('blob:')) {
      URL.revokeObjectURL(previewSrc)
    }

    if (nextValue.iconFile) {
      const nextPreviewSrc = URL.createObjectURL(nextValue.iconFile)
      setIcon(nextValue.iconUrl)
      setIconFile(nextValue.iconFile)
      setPreviewSrc(nextPreviewSrc)
      setIconSource(nextValue.iconSource)
      setDraftCurrentResultIcon(nextValue.iconSource === 'custom' ? nextPreviewSrc : undefined)
      setSelectedResultIndex(-1)
      setIconCustomization(undefined)
      setIconStatus('ready')
      return
    }

    if (!nextValue.iconUrl) {
      setIcon(undefined)
      setIconFile(undefined)
      setPreviewSrc(undefined)
      setIconSource(nextValue.iconSource)
      setDraftCurrentResultIcon(undefined)
      setIconCustomization(undefined)
      setIconStatus('idle')
      return
    }

    const optimisticPreview = nextValue.previewSrc ?? nextValue.iconUrl
    iconResolveJobIdRef.current += 1
    const nextJobId = iconResolveJobIdRef.current

    // Show selected icon immediately so the user sees feedback on first click.
    setIcon(nextValue.iconUrl)
    setIconFile(undefined)
    setPreviewSrc(optimisticPreview)
    setIconSource(nextValue.iconSource)
    setDraftCurrentResultIcon(nextValue.iconSource === 'custom' ? optimisticPreview : undefined)
    setIconCustomization(undefined)
    setIconStatus('ready')

    try {
      const localIcon = await ensureLocalReadyIcon(nextValue.iconUrl)
      if (iconResolveJobIdRef.current !== nextJobId) {
        return
      }

      setIcon(localIcon)
      setPreviewSrc(localIcon)
      setIconStatus('ready')
    } catch {
      if (iconResolveJobIdRef.current !== nextJobId) {
        return
      }

      // Keep optimistic preview instead of dropping icon selection.
      setIconStatus('ready')
    }
  }

  return (
    <>
      <motion.div
        className="modal-backdrop add-url-backdrop"
        role="presentation"
        {...getModalBackdropAnimation(shouldReduceMotion)}
        transition={{ duration: shouldReduceMotion ? 0.18 : 0.26, ease: MODAL_EASE }}
      >
        {!isLauneyLabsOpen ? (
          mode === 'add' || mode === 'edit' ? (
            <motion.section
              ref={flowRef}
              className={`add-link-flow${onboardingStep === 'results' ? ' is-results' : ''}${isColorPickerOpen ? ' has-color-popover' : ''}`}
              style={{ left: isColorPickerOpen ? -colorLayoutShift : 0 }}
              aria-labelledby={titleId}
              {...getCenteredModalAnimation(shouldReduceMotion)}
              transition={{ duration: shouldReduceMotion ? 0.18 : MODAL_DURATION, ease: MODAL_EASE }}
            >
              <button className="modal-close add-link-flow-close" type="button" aria-label="Закрыть" onClick={handleClose}>
                <X size={18} weight="bold" />
              </button>
              <AnimatePresence initial={false}>
              {onboardingStep === 'intro' ? (
            <motion.div
              key="intro"
              className="add-link-onboarding"
              initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, x: 36 }}
              animate={{ opacity: 1, x: 0 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, x: -56 }}
              transition={{ type: 'tween', duration: shouldReduceMotion ? 0.18 : 0.3, ease: MODAL_EASE }}
            >
              <div className="add-link-onboarding-art" aria-hidden="true">
                <img className="add-link-onboarding-icon add-link-onboarding-icon-table" src={onboardingTable} alt="" />
                <img className="add-link-onboarding-icon add-link-onboarding-icon-weather" src={onboardingWeather} alt="" />
                <img className="add-link-onboarding-icon add-link-onboarding-icon-music" src={onboardingMusic} alt="" />
                <img className="add-link-onboarding-icon add-link-onboarding-icon-podcast" src={onboardingPodcast} alt="" />
                <img className="add-link-onboarding-icon add-link-onboarding-icon-translate" src={onboardingTranslate} alt="" />
              </div>

              <div className="add-link-onboarding-copy">
                <h2 id={titleId}>Создание ссылки<br />в несколько шагов</h2>
                <p>Укажите название и ссылку — Launey найдёт подходящую иконку в App Store или на сайтах. Или выберите свою.</p>
              </div>

              <button className="modal-button modal-button-primary add-link-onboarding-start" type="button" onClick={handleStartOnboarding}>
                Продолжить
              </button>
            </motion.div>
              ) : (
            <motion.form
              key="details"
              className={`add-link-details${onboardingStep === 'searching' ? ' is-searching' : ''}${onboardingStep === 'results' ? ' is-results' : ''}`}
              aria-labelledby={titleId}
              onSubmit={(event) => event.preventDefault()}
              initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, x: 56 }}
              animate={{ opacity: 1, x: 0 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, x: -56 }}
              transition={{ type: 'tween', duration: shouldReduceMotion ? 0.18 : 0.3, ease: MODAL_EASE }}
            >
              {onboardingStep === 'results' ? (
                <motion.div
                  className="add-link-results"
                  initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: shouldReduceMotion ? 0.18 : 0.28, ease: MODAL_EASE }}
                >
                  <div className="add-link-details-header">
                    <h2 id={titleId}>{mode === 'edit' ? 'Изменить ссылку' : 'Новая ссылка'}</h2>
                  </div>

                  <div className={`add-link-results-preview${showWebControls ? ' has-web-controls' : ''}`} aria-label="Выбранная иконка">
                    <div className="add-link-details-preview-card is-ghost" aria-hidden="true">
                      <span className="add-link-details-preview-icon" />
                      <span className="add-link-details-preview-label" />
                    </div>
                    <div className={`add-link-results-selected${showWebControls ? ' is-web-source' : ''}`}>
                      {showWebControls ? <CustomizableIcon className="add-link-web-icon" src={selectedResultIcon} customization={previewCustomization} contentFit={iconSource === 'custom' ? 'cover' : 'contain'} /> : <img src={selectedResultIcon} alt="Выбранная иконка" />}
                      <span className="add-link-selected-title" style={{ fontSize: `${resultTitleFontSize}px` }} title={title.trim()}>{title.trim() || 'Новая ссылка'}</span>
                    </div>
                    {showWebControls ? <div className="add-link-web-controls">
                      <div className="add-link-web-size-row"><div className="add-link-web-size"><span>Размер</span><strong>{webCustomization.scale}%</strong></div>
                      <LauneyLabsSlider ariaLabel="Размер иконки" min={20} max={120} snapTo={100} value={webCustomization.scale} onChange={(scale) => setIconCustomization({ ...webCustomization, scale })} /></div>
                      <div className="add-link-web-background"><div className="add-link-web-label"><span>Подложка</span><strong>{webCustomization.hasBackground ? 'Включена' : 'Выключена'}</strong></div><div>
                        {webCustomization.hasBackground ? <button type="button" className="add-link-color-swatch" aria-label="Выбрать цвет подложки" aria-expanded={Boolean(colorPicker)} style={{ background: previewCustomization.backgroundColor }} onClick={() => {
                          const rect = flowRef.current?.getBoundingClientRect()
                          if (!rect) return
                          setColorFormat('hex')
                          setColorInput(formatColorValue(webCustomization.backgroundColor, 'hex'))
                          setEyedropperError('')
                          setColorPicker({ color: webCustomization.backgroundColor, point: hexToPalettePoint(webCustomization.backgroundColor), x: rect.right + 12 + 400 <= window.innerWidth ? rect.right + 12 : Math.max(8, rect.left - 412), y: Math.max(8, Math.min(rect.top + 60, window.innerHeight - 430)) })
                        }} /> : null}
                        <Switch checked={webCustomization.hasBackground} ariaLabel="Подложка" onChange={(hasBackground) => { setIconCustomization({ ...webCustomization, hasBackground }); if (!hasBackground) setColorPicker(null) }} />
                      </div></div>
                    </div> : <div className="add-link-details-preview-card is-ghost" aria-hidden="true">
                      <span className="add-link-details-preview-icon" />
                      <span className="add-link-details-preview-label" />
                    </div>}
                  </div>

                  <p className="add-link-results-copy">Ниже располагаются подходящие иконки по вашему запросу. Название и ссылку можно изменить в любой момент.</p>

                  <div className={`add-link-results-tabs is-${resultSource}`} role="tablist" aria-label="Источник иконок">
                    <button className={resultSource === 'appstore' ? 'is-active' : ''} type="button" role="tab" aria-selected={resultSource === 'appstore'} onClick={() => handleResultSourceChange('appstore')}>
                      <Globe size={16} weight="bold" />
                      Глобальный поиск
                    </button>
                    <button className={resultSource === 'custom' ? 'is-active' : ''} type="button" role="tab" aria-selected={resultSource === 'custom'} onClick={() => handleResultSourceChange('custom')}>
                      <ImageSquare size={16} weight="bold" />
                      Своя иконка
                    </button>
                  </div>

                  <input
                    ref={customIconInputRef}
                    className="icon-picker-input"
                    type="file"
                    accept="image/*"
                    aria-hidden="true"
                    tabIndex={-1}
                    onChange={handleCustomIconFileChange}
                  />

                  {resultSource === 'appstore' ? (
                    displayedCandidates.length > 0 || (isAppStoreCandidatesLoading || isWebCandidatesLoading) ? <div className="add-link-results-candidates">
                      {canScrollCandidatesLeft ? (
                        <button className="add-link-results-scroll is-left" type="button" aria-label="Показать предыдущие иконки" onClick={() => scrollCandidates('back')}>
                          <CaretLeft size={18} weight="bold" />
                        </button>
                      ) : null}
                      <div className="add-link-results-candidate-viewport" ref={candidateScrollRef} onScroll={() => {
                        setCandidateTooltip(null)
                        updateCandidateScrollButtons()
                      }}>
                        <div className="add-link-results-candidate-list">
                          {displayedCandidates.map((candidate, index) => {
                            const isCurrentIcon = Boolean(currentResultIcon) && index === 0
                            const source = isCurrentIcon
                              ? (draftCurrentResultIcon ? 'custom' : initialValue?.iconSource)
                              : appStoreCandidates.includes(candidate) ? 'appstore' : 'site'
                            const sourceLabel = source === 'appstore' ? 'App Store' : source === 'site' ? 'Глобальный поиск' : source === 'custom' ? 'Своя иконка' : null
                            const candidateName = getCompactCandidateName(candidateNames[candidate] ?? title)
                            const tooltipLabel = sourceLabel ? `${candidateName} | ${sourceLabel}` : candidateName
                            return (
                            <button
                              className={`add-link-results-candidate${webCandidates.includes(candidate) && !appStoreCandidates.includes(candidate) ? ' is-web-source' : ''}${isCurrentIcon ? ' is-current' : ''}${index === selectedResultIndex && !isCurrentIcon ? ' is-selected' : ''}`}
                              type="button"
                              key={`${candidate}-${index}`}
                              aria-label={`${isCurrentIcon ? 'Текущая иконка' : 'Выбрать иконку'}: ${tooltipLabel}`}
                              aria-pressed={index === selectedResultIndex}
                              onClick={() => handleResultIconSelect(index)}
                              onMouseEnter={(event) => showCandidateTooltip(event.currentTarget, tooltipLabel)}
                              onMouseLeave={() => setCandidateTooltip(null)}
                              onFocus={(event) => showCandidateTooltip(event.currentTarget, tooltipLabel)}
                              onBlur={() => setCandidateTooltip(null)}
                            >
                              <CandidateIcon src={candidate} needsContrast={webCandidates.includes(candidate) && !appStoreCandidates.includes(candidate)} />
                              {isCurrentIcon ? <span className="add-link-results-current-badge" aria-label="Текущая иконка"><Check size={14} weight="bold" /></span> : null}
                            </button>
                            )
                          })}
                          {(isAppStoreCandidatesLoading || isWebCandidatesLoading) ? Array.from({ length: 5 }, (_, index) => (
                            <span className="add-link-results-candidate-skeleton" aria-hidden="true" key={`loading-candidate-${index}`} />
                          )) : null}
                        </div>
                      </div>
                      {canScrollCandidatesRight ? (
                        <button className="add-link-results-scroll is-right" type="button" aria-label="Показать следующие иконки" onClick={() => scrollCandidates('forward')}>
                          <CaretRight size={18} weight="bold" />
                        </button>
                      ) : null}
                    </div> : <div className="add-link-results-empty">Не нашлось подходящих иконок.</div>
                  ) : (
                    <button className="add-link-results-custom" type="button" onClick={() => customIconInputRef.current?.click()}>
                      <ImageSquare size={20} weight="bold" />
                      Выбрать свою иконку
                    </button>
                  )}

                  <div className="add-link-results-fields">
                    <label>
                      <span>Название</span>
                      <input className="modal-input" value={title} onChange={(event) => handleTitleChange(event.target.value)} autoComplete="off" />
                    </label>
                    <label>
                      <span>Ссылка</span>
                      <input className="modal-input" value={url} onChange={(event) => handleUrlChange(event.target.value)} inputMode="url" autoComplete="off" />
                    </label>
                  </div>

                  <div className="add-link-results-actions">
                    <button className={`modal-button add-link-results-new-search${isNewSearchReady ? ' modal-button-light' : ' modal-button-secondary'}`} type="button" onClick={handleStartNewSearch}>
                      <ArrowsClockwise size={20} weight="bold" />
                      Новый поиск
                    </button>
                    <button className="modal-button modal-button-primary" type="button" onClick={() => void handleSubmit()} disabled={!canSave}>
                      Сохранить
                    </button>
                  </div>
                </motion.div>
              ) : (
              <>
              <div className={`add-link-details-panel add-link-details-form-panel${isSearchContentVisible ? ' is-hidden' : ''}`}>
              <div className="add-link-details-header">
                <h2 id={onboardingStep === 'searching' ? undefined : titleId}>Новая ссылка</h2>
              </div>

              <div className="add-link-details-preview" aria-hidden="true">
                <div className="add-link-details-preview-card is-ghost">
                  <span className="add-link-details-preview-icon" />
                  <span className="add-link-details-preview-label" />
                </div>
                <div className="add-link-details-preview-card is-primary">
                  <OnboardingPlaceholder />
                  <span className={`add-link-details-preview-label${title.trim() ? ' has-title' : ''}${iconPreviewLabelSize}`}>
                    <span className="add-link-details-preview-label-ghost" />
                    <span className="add-link-details-preview-label-text tile-title">{title.trim()}</span>
                  </span>
                </div>
                <div className="add-link-details-preview-card is-ghost">
                  <span className="add-link-details-preview-icon" />
                  <span className="add-link-details-preview-label" />
                </div>
              </div>

              <p className="add-link-details-copy">Укажите название и ссылку, а Launey найдёт подходящую иконку и поможет настроить размер и цвет подложки, если потребуется.</p>

              <div className="add-link-details-fields">
                <label>
                  <span>Название</span>
                  <input className="modal-input" value={title} onChange={(event) => handleTitleChange(event.target.value)} placeholder="Например: launey" autoComplete="off" />
                </label>
                <label>
                  <span>Ссылка</span>
                  <input className="modal-input" value={url} onChange={(event) => handleUrlChange(event.target.value)} placeholder="Например: launey.app" inputMode="url" autoComplete="off" />
                </label>
              </div>

              <button className="modal-button modal-button-primary add-link-details-search" type="button" onClick={handleStartIconSearch} disabled={!canStartIconSearch}>
                Начать поиск
              </button>
              </div>

              <div className={`add-link-details-panel add-link-icon-search-panel${isSearchContentVisible ? ' is-visible' : ''}`} aria-hidden={!isSearchContentVisible}>
                <div className={`add-link-icon-search${shouldReduceMotion ? ' is-reduced-motion' : ''}`}>
                  {isSearchContentVisible ? <IconSearchPlaceholder cycle={searchCycle} shouldReduceMotion={shouldReduceMotion} /> : null}
                  <div className="add-link-icon-search-copy">
                    <h2 id={onboardingStep === 'searching' ? titleId : undefined}>Поиск иконки...</h2>
                    <p>Обычно это не занимает много времени</p>
                  </div>
                </div>
              </div>
              </>
              )}
            </motion.form>
              )}
              </AnimatePresence>
            </motion.section>
          ) : (
          <motion.form
          className="add-url-modal"
          aria-labelledby={titleId}
          onSubmit={handleSubmit}
          {...getCenteredModalAnimation(shouldReduceMotion)}
          transition={{ duration: shouldReduceMotion ? 0.18 : MODAL_DURATION, ease: MODAL_EASE }}
        >
        <div className="modal-header">
          <h2 id={titleId}>Изменить URL</h2>
          <button className="modal-close" type="button" aria-label="Закрыть" onClick={handleClose}>
            <X size={18} weight="bold" />
          </button>
        </div>

        <div className="modal-content">
          <div className="icon-picker-column">
            <button
              className={`${isIconPickerDisabled ? 'icon-picker is-disabled' : 'icon-picker'}${iconStatus === 'loading' ? ' is-loading' : ''}${previewSrc ? ' has-image' : ''}`}
              type="button"
              disabled={isIconPickerDisabled || iconStatus === 'loading'}
              aria-label={previewSrc ? 'Заменить иконку' : 'Выбрать иконку'}
              onClick={() => customIconInputRef.current?.click()}
            >
              {iconStatus === 'loading' ? (
                <span className="icon-picker-loading" aria-hidden="true" />
              ) : previewSrc ? (
                <CustomizableIcon
                  className="icon-picker-custom-preview"
                  src={previewSrc}
                  customization={iconCustomization}
                  alt=""
                  loading="eager"
                  decoding="sync"
                />
              ) : (
                <span className="icon-picker-placeholder">
                  <Link size={26} weight="bold" />
                </span>
              )}
              {previewSrc && iconStatus !== 'loading' ? (
                <span className="icon-picker-replace" aria-hidden="true">
                  <ArrowsClockwise size={18} weight="bold" />
                </span>
              ) : null}
            </button>
            {previewSrc ? (
              <button className="icon-enhance-button" type="button" onClick={() => setIsLauneyLabsOpen(true)}>
                Улучшить
              </button>
            ) : null}
          </div>

          <div className="modal-fields">
            <input
              className="modal-input"
              value={title}
              onChange={(event) => handleTitleChange(event.target.value)}
              placeholder="Название"
              autoComplete="off"
            />
            <input
              className="modal-input"
              value={url}
              onChange={(event) => handleUrlChange(event.target.value)}
              placeholder="URL"
              inputMode="url"
              autoComplete="off"
            />
          </div>
        </div>

        <div className="modal-actions">
          <button className="modal-button modal-button-secondary" type="button" onClick={handleClose}>
            Отмена
          </button>
          <button className="modal-button modal-button-primary" type="submit" disabled={!canSave}>
            Сохранить
          </button>
        </div>
          </motion.form>
          )
        ) : null}
      </motion.div>
      {colorPicker ? <section ref={colorPopoverRef} className="modal-surface add-link-color-popover" role="dialog" aria-label="Цвет подложки" style={{ left: colorPicker.x, top: colorPicker.y }} onKeyDown={(event) => { if (event.key === 'Escape') setColorPicker(null) }}>
        <div className="add-link-color-header"><strong>Цвет подложки</strong><button type="button" className="modal-close" aria-label="Закрыть выбор цвета" onClick={() => setColorPicker(null)}><X size={18} weight="bold" /></button></div>
        <button type="button" className="launey-labs-color-palette" aria-label="Палитра цвета" onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); const rect = event.currentTarget.getBoundingClientRect(); const point = { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) }; const color = palettePointToHex(point.x, point.y); setColorPicker({ ...colorPicker, color, point }); setColorInput(formatColorValue(color, colorFormat)) }} onPointerMove={(event) => { if (!event.currentTarget.hasPointerCapture(event.pointerId)) return; const rect = event.currentTarget.getBoundingClientRect(); const point = { x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)) }; const color = palettePointToHex(point.x, point.y); setColorPicker({ ...colorPicker, color, point }); setColorInput(formatColorValue(color, colorFormat)) }}><span className="launey-labs-color-thumb" style={{ left: `${colorPicker.point.x * 100}%`, top: `${colorPicker.point.y * 100}%` }} /></button>
        <div className="add-link-color-tools">
          <div className={`launey-labs-color-format add-link-color-format is-${colorFormat}`} role="group" aria-label="Формат цвета">{(['hex', 'rgb', 'hsb'] as const).map((format) => <button key={format} type="button" aria-pressed={colorFormat === format} onClick={() => { setColorFormat(format); setColorInput(formatColorValue(colorPicker.color, format)) }}>{format.toUpperCase()}</button>)}</div>
          <button className="add-link-eyedropper" type="button" aria-label="Выбрать цвет с экрана" title="Выбрать цвет с экрана" onClick={() => {
            const EyeDropper = (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } }).EyeDropper
            setEyedropperError('')
            const pickColor = EyeDropper
              ? new EyeDropper().open().then(({ sRGBHex }) => sRGBHex)
              : fetch('/api/color-sampler', { method: 'POST', headers: { 'X-Launey-Color-Sampler': '1' } }).then(async (response) => {
                  if (!response.ok) throw new Error('Color sampler unavailable')
                  const result = await response.json() as { color?: string; cancelled?: string }
                  if (result.cancelled) return undefined
                  if (!result.color) throw new Error('Invalid color')
                  return result.color
                })
            void pickColor.then((color) => {
              if (!color) return
              setColorPicker((current) => current ? { ...current, color, point: hexToPalettePoint(color) } : current)
              setColorInput(formatColorValue(color, colorFormat))
            }).catch((error: unknown) => {
              if (!(error instanceof DOMException && error.name === 'AbortError')) setEyedropperError('Не удалось запустить пипетку. Убедитесь, что запущена актуальная версия приложения Launey.')
            })
          }}><Eyedropper size={18} weight="bold" /></button>
        </div>
        {eyedropperError ? <p className="add-link-eyedropper-error" role="status">{eyedropperError}</p> : null}
        <input className="modal-input" aria-label="Значение цвета" value={colorInput} onChange={(event) => { const value = event.target.value; setColorInput(value); const color = parseColorValue(value, colorFormat); if (color) setColorPicker({ ...colorPicker, color, point: hexToPalettePoint(color) }) }} spellCheck={false} />
        <div className="add-link-color-actions"><button className="modal-button modal-button-primary" type="button" disabled={!parseColorValue(colorInput, colorFormat)} onClick={() => { const color = parseColorValue(colorInput, colorFormat); if (!color) return; setIconCustomization({ ...webCustomization, backgroundColor: color }); setColorPicker(null) }}>Применить</button><button className="modal-button modal-button-secondary" type="button" onClick={() => setColorPicker(null)}>Отмена</button></div>
      </section> : null}

      <LauneyLabsModal
        isOpen={isLauneyLabsOpen}
        iconSrc={previewSrc}
        title={title}
        initialValue={iconCustomization}
        onClose={() => setIsLauneyLabsOpen(false)}
        onSave={(nextCustomization) => {
          setIconCustomization(nextCustomization)
          setAddFrame(true)
          setIsLauneyLabsOpen(false)
        }}
      />
      {candidateTooltip ? (
        <ModalPortal>
          <span
            className="add-link-results-floating-tooltip"
            role="tooltip"
            style={{ left: candidateTooltip.x, top: candidateTooltip.y }}
          >
            {candidateTooltip.label}
          </span>
        </ModalPortal>
      ) : null}
    </>
  )
}

const iconSearchCandidates = [onboardingMusic, onboardingTranslate, onboardingWeather, onboardingTable, onboardingSiri]

function IconSearchPlaceholder({ cycle, shouldReduceMotion }: { cycle: number; shouldReduceMotion: boolean }) {
  const candidateIndex = cycle % iconSearchCandidates.length
  const previousCandidateIndex = (candidateIndex - 1 + iconSearchCandidates.length) % iconSearchCandidates.length
  const centerCandidate = iconSearchCandidates[candidateIndex]
  const leftCandidate = iconSearchCandidates[previousCandidateIndex]

  return (
    <div key={cycle} className={`add-link-icon-search-stage${shouldReduceMotion ? ' is-reduced-motion' : ''}`} aria-hidden="true">
      <div className="add-link-icon-search-stack-card is-left">
        <img src={leftCandidate} alt="" />
      </div>
      <div className="add-link-icon-search-stack-card is-center">
        <OnboardingPlaceholder className="add-link-icon-search-template" />
        <img className="add-link-icon-search-reveal" src={centerCandidate} alt="" />
      </div>
      <div className="add-link-icon-search-stack-card is-right">
        <OnboardingPlaceholder />
      </div>
      <div className="add-link-icon-search-stack-card is-next" aria-hidden="true">
        <OnboardingPlaceholder />
      </div>
    </div>
  )
}

function OnboardingPlaceholder({ className = '' }: { className?: string }) {
  return <img className={`${className} add-link-placeholder`.trim()} src={onboardingPlaceholder} alt="" />
}

function getSiteNameFromUrl(rawUrl: string) {
  const value = rawUrl.trim()
  if (!value) {
    return ''
  }

  try {
    const normalizedUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`
    const hostname = new URL(normalizedUrl).hostname.toLowerCase().replace(/^www\./, '')
    const labels = hostname.split('.').filter(Boolean)

    if (labels.length === 0) {
      return ''
    }

    const commonSecondLevelDomains = new Set(['co', 'com', 'net', 'org', 'gov', 'edu', 'ac'])
    const siteLabelIndex =
      labels.length >= 3 && labels.at(-1)?.length === 2 && commonSecondLevelDomains.has(labels.at(-2) ?? '')
        ? labels.length - 3
        : Math.max(0, labels.length - 2)
    const siteName = labels[siteLabelIndex]

    return siteName ? siteName.charAt(0).toUpperCase() + siteName.slice(1) : ''
  } catch {
    return ''
  }
}

function getNormalizedHttpUrl(rawUrl: string) {
  const value = rawUrl.trim()
  if (!value) {
    return ''
  }

  try {
    const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`
    const parsedUrl = new URL(candidate)

    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return ''
    }

    const hostname = parsedUrl.hostname.toLowerCase()
    if (!hostname || (!hostname.includes('.') && hostname !== 'localhost')) {
      return ''
    }

    return parsedUrl.toString()
  } catch {
    return ''
  }
}

/**
 * App Store lookup needs a real domain name. A value such as `1`, `1.1`, or an
 * unfinished hostname may parse as a URL, but it cannot provide a meaningful
 * application search query.
 */
function getSearchableHttpUrl(rawUrl: string) {
  const normalizedUrl = getNormalizedHttpUrl(rawUrl)
  if (!normalizedUrl) {
    return ''
  }

  const hostname = new URL(normalizedUrl).hostname.toLowerCase()
  const labels = hostname.split('.')
  const hasValidLabels = labels.length >= 2 && labels.every((label) =>
    /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i.test(label),
  )
  const topLevelDomain = labels.at(-1) ?? ''

  if (!hasValidLabels || !/^[a-z]{2,63}$/i.test(topLevelDomain)) {
    return ''
  }

  return normalizedUrl
}

function normalizeAppStoreQuery(value: string) {
  return value.trim().toLocaleLowerCase('ru-RU').replace(/\s+/g, ' ')
}

function buildIconSearchQuery(title: string, rawUrl: string) {
  const name = title.trim()
  const domainTerms = getDomainSearchTerms(rawUrl)
  return [name, ...domainTerms].filter(Boolean).join(' | ')
}

function CandidateIcon({ src, needsContrast }: { src: string; needsContrast: boolean }) {
  const [background, setBackground] = useState<string | undefined>()

  useEffect(() => {
    setBackground(undefined)
    if (!needsContrast) return
    let cancelled = false

    function sample(image: HTMLImageElement) {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 48
        canvas.height = 48
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return false
        context.drawImage(image, 0, 0, 48, 48)
        const pixels = context.getImageData(0, 0, 48, 48).data
        let weightedBrightness = 0
        let totalAlpha = 0
        for (let i = 0; i < pixels.length; i += 4) {
          const alpha = pixels[i + 3] / 255
          weightedBrightness += (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]) * alpha
          totalAlpha += alpha
        }
        if (totalAlpha && !cancelled) setBackground(weightedBrightness / totalAlpha > 140 ? '#24262B' : '#F5F5F7')
        return true
      } catch {
        return false
      }
    }

    function loadAndSample(url: string, allowCache: boolean) {
      const image = new Image()
      image.onload = () => {
        if (!sample(image) && allowCache && !cancelled) {
          void cacheRemoteIcon(src).then((local) => { if (!cancelled) loadAndSample(local, false) }).catch(() => {})
        }
      }
      image.src = url
    }
    loadAndSample(src, /^https?:\/\//i.test(src))
    return () => { cancelled = true }
  }, [src, needsContrast])

  return <img src={src} alt="" style={needsContrast ? { backgroundColor: background ?? '#808080' } : undefined} />
}

function getDomainSearchTerms(rawUrl: string) {
  try {
    const value = rawUrl.trim()
    if (!value) return []
    const normalizedUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`
    return new URL(normalizedUrl).hostname
      .toLowerCase()
      .replace(/^www\./, '')
      .split('.')
      .filter((label) => label.length >= 2)
  } catch {
    return []
  }
}

function getAppStoreSearchQueries(value: string) {
  const pieces = value.split('|').map((piece) => piece.trim()).filter(Boolean)
  const queries = pieces.flatMap((piece) => {
    const normalizedPiece = piece.replace(/[._\-/]+/g, ' ').replace(/\s+/g, ' ').trim()
    const words = normalizedPiece.split(' ').filter((word) => isUsefulIconSearchWord(word))
    return [piece, normalizedPiece, words.slice(0, 2).join(' '), ...words]
  })

  return Array.from(new Set(queries
    .map(normalizeAppStoreQuery)
    .filter((query) => query.length >= 2 && !GENERIC_ICON_SEARCH_WORDS.has(query)),
  )).slice(0, 6)
}

const GENERIC_ICON_SEARCH_WORDS = new Set([
  'app', 'biz', 'com', 'edu', 'gov', 'info', 'io', 'me', 'mobi', 'mos',
  'net', 'org', 'pro', 'ru', 'su', 'tv', 'uk', 'us', 'www',
])

function isUsefulIconSearchWord(value: string) {
  const normalized = value.trim().toLocaleLowerCase('ru-RU')
  return normalized.length >= 3 && !GENERIC_ICON_SEARCH_WORDS.has(normalized)
}

async function searchWebIconCandidates(title: string, url: string, signal?: AbortSignal): Promise<WebIconSearchResult> {
  const context = getBrandContext(url, title)
  const candidates: import('../../lib/brandIcons').BrandIcon[] = []
  const local = searchLocalBrandIcons([...context.queries, context.domain.split('.')[0] ?? '']).catch(() => [])
  const remote = collectRemoteBrandIcons({
    domain: context.domain,
    queries: context.queries,
    isCancelled: () => Boolean(signal?.aborted),
    onResult: (icon) => candidates.push(icon),
    onError: () => {},
  }).catch(() => {})
  const [localResults] = await Promise.all([local, remote])
  const results = [...localResults, ...candidates]
  return {
    icons: results.map((result) => result.localIcon),
    names: Object.fromEntries(results.map((result) => [result.localIcon, result.name])),
  }
}

async function resolveAutomaticIcon(searchQuery: string, signal: AbortSignal) {
  const [result] = await searchAppStoreIconResults(searchQuery, signal)
  if (result) {
    return { iconUrl: result.iconUrl, bundleId: result.bundleId, iconSource: 'appstore' as const }
  }

  return undefined
}

async function searchAppStoreIconResults(searchQuery: string, signal: AbortSignal) {
  const timeoutController = new AbortController()
  const cancelTimedOutRequest = () => timeoutController.abort()
  const timeoutId = window.setTimeout(cancelTimedOutRequest, 7_000)
  signal.addEventListener('abort', cancelTimedOutRequest, { once: true })

  try {
    const queries = getAppStoreSearchQueries(searchQuery)
    const results: AppStoreIconResult[] = []
    for (const [index, query] of queries.entries()) {
      const response = await fetch(`/api/app-store-icon?query=${encodeURIComponent(query)}`, { signal: timeoutController.signal })
      if (!response.ok) continue
      const payload = (await response.json()) as AppStoreSearchPayload
      const group = (payload.ok ? payload.results ?? [] : []).map((result) => ({
        ...result,
        score: result.score + (queries.length - index) * 1_000,
      }))
      results.push(...group)
      // The first useful query is normally the least ambiguous. Stopping here
      // protects App Store from a fan-out of regional requests.
      if (group.length > 0) break
    }
    results.sort((left, right) => right.score - left.score)
    const seenArtwork = new Set<string>()
    const seenProducts = new Set<string>()
    const uniqueResults = results.filter((result) => {
      if (!result.iconUrl) return false
      const artworkKey = getAppStoreArtworkKey(result.iconUrl)
      const productKey = getAppStoreProductKey(result.bundleId)
      if (seenArtwork.has(artworkKey) || (productKey && seenProducts.has(productKey))) return false
      seenArtwork.add(artworkKey)
      if (productKey) seenProducts.add(productKey)
      return true
    })


    return uniqueResults
  } catch (error) {
    if (signal.aborted) {
      throw error
    }

    if (timeoutController.signal.aborted) {
      return []
    }

    return []
  } finally {
    window.clearTimeout(timeoutId)
    signal.removeEventListener('abort', cancelTimedOutRequest)
  }
}

function getAppStoreArtworkKey(iconUrl: string) {
  try {
    const url = new URL(iconUrl)
    // Apple can return the same artwork through different CDN hosts, formats,
    // and cache query strings. The asset path is the stable identity.
    return url.pathname
      .replace(/\/(?:100|120|180|400|512)x(?:100|120|180|400|512)bb(?:-\d+)?(?=\.)/i, '/artwork')
      .replace(/\.(?:webp|png|jpe?g)$/i, '')
  } catch {
    return iconUrl
  }
}

function getAppStoreProductKey(bundleId: string | undefined) {
  // App Store splits one product into locale packages such as
  // com.amazon.Amazon, com.amazon.AmazonDE and com.amazon.AmazonFR.
  // The trailing uppercase locale is not a distinct icon choice.
  return bundleId?.trim().replace(/[A-Z]{2}$/, '') ?? ''
}

function getCandidateBundleIds(results: AppStoreIconResult[]) {
  return Object.fromEntries(results.flatMap((result) => (
    result.bundleId ? [[result.iconUrl, result.bundleId]] : []
  )))
}

function getCandidateNames(results: AppStoreIconResult[]) {
  return Object.fromEntries(results.map((result) => [result.iconUrl, result.matchedName || result.title || 'Иконка']))
}

function getCompactCandidateName(value: string) {
  const words = value.trim().split(/\s+/).filter(Boolean)
  return words.length > 3 ? `${words.slice(0, 3).join(' ')}…` : words.join(' ')
}


async function ensureLocalReadyIcon(iconUrl: string) {
  const localIcon = iconUrl.startsWith('data:image/') || isCachedIconPath(iconUrl) ? iconUrl : await cacheRemoteIcon(iconUrl)
  await preloadLocalIcon(localIcon)
  return localIcon
}

async function preloadLocalIcon(path: string) {
  await new Promise<void>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('ICON_PRELOAD_FAILED'))
    image.src = path

    if (typeof image.decode === 'function') {
      image.decode().then(resolve).catch(() => {
        // fallback to onload/onerror handlers
      })
    }
  })
}

function getInitialPreviewSrc(icon: string | undefined) {
  if (!icon?.trim()) {
    return undefined
  }

  if (isStoredIconPath(icon) || /^https?:\/\//i.test(icon) || icon.startsWith('data:image/')) {
    return icon
  }

  return undefined
}
