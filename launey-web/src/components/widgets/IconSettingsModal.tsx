import { type ChangeEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ImageSquare, MagnifyingGlass, MagicWand, X } from '@phosphor-icons/react'
import { ModalPortal } from './ModalPortal'
import {
  MODAL_DURATION,
  MODAL_EASE,
  getCenteredModalAnimation,
  getModalBackdropAnimation,
} from './modalMotion'
import './AddUrlModal.css'
import './IconSettingsModal.css'

type IconSettingsTab = 'appstore' | 'custom' | 'global'
type AppStoreCountry = 'us' | 'ru'

interface AppStoreIconResult {
  iconUrl: string
  appUrl: string
  title: string
  score: number
}

interface AppStoreSearchPayload {
  ok: boolean
  results?: AppStoreIconResult[]
  error?: string
}

interface IconSettingsResult {
  iconUrl?: string
  iconFile?: File
  previewSrc?: string
  iconSource?: 'appstore' | 'site' | 'generated' | 'custom'
}

interface IconSettingsModalProps {
  isOpen: boolean
  title: string
  url: string
  initialIcon?: string
  onClose: () => void
  onSave: (result: IconSettingsResult) => void | Promise<void>
}

export function IconSettingsModal({ isOpen, title, url, initialIcon, onClose, onSave }: IconSettingsModalProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())

  return (
    <ModalPortal>
      <AnimatePresence>
        {isOpen ? (
          <IconSettingsModalContent
            key={title || 'icon-settings'}
            title={title}
            url={url}
            initialIcon={initialIcon}
            onClose={onClose}
            onSave={onSave}
            shouldReduceMotion={shouldReduceMotion}
          />
        ) : null}
      </AnimatePresence>
    </ModalPortal>
  )
}

interface IconSettingsModalContentProps {
  title: string
  url: string
  initialIcon?: string
  onClose: () => void
  onSave: (result: IconSettingsResult) => void | Promise<void>
  shouldReduceMotion: boolean
}

function IconSettingsModalContent({
  title,
  initialIcon,
  onClose,
  onSave,
  shouldReduceMotion,
}: IconSettingsModalContentProps) {
  const titleId = useId()
  const fileId = useId()
  const [activeTab, setActiveTab] = useState<IconSettingsTab>('appstore')
  const [searchTitle, setSearchTitle] = useState(title)
  const [country, setCountry] = useState<AppStoreCountry>('us')
  const [searchStateByCountry, setSearchStateByCountry] = useState<
    Record<AppStoreCountry, { status: 'idle' | 'loading' | 'success' | 'empty' | 'error'; results: AppStoreIconResult[] }>
  >({
    us: { status: 'idle', results: [] },
    ru: { status: 'idle', results: [] },
  })
  const [selectedIconUrl, setSelectedIconUrl] = useState<string | undefined>(
    initialIcon && /^https?:\/\//i.test(initialIcon) ? initialIcon : undefined,
  )
  const [selectedIconFile, setSelectedIconFile] = useState<File | undefined>()
  const [selectedFilePreview, setSelectedFilePreview] = useState<string | undefined>()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const requestIdRef = useRef(0)

  const trimmedTitle = searchTitle.trim()
  const selectedCountryState =
    trimmedTitle.length >= 1 ? searchStateByCountry[country] : { status: 'idle' as const, results: [] }
  const hasSelection = Boolean(selectedIconUrl || selectedIconFile)
  const canSave = activeTab !== 'global' && hasSelection

  const sortedResults = useMemo(
    () => [...selectedCountryState.results].sort((first, second) => second.score - first.score),
    [selectedCountryState.results],
  )

  useEffect(() => {
    return () => {
      if (selectedFilePreview?.startsWith('blob:')) {
        URL.revokeObjectURL(selectedFilePreview)
      }
    }
  }, [selectedFilePreview])

  useEffect(() => {
    if (activeTab !== 'appstore') {
      return
    }

    if (trimmedTitle.length < 1) {
      requestIdRef.current += 1
      return
    }

    requestIdRef.current += 1
    const requestId = requestIdRef.current
    const abortController = new AbortController()
    const searchTimer = window.setTimeout(() => {
      let didTimeout = false
      const requestTimeout = window.setTimeout(() => {
        didTimeout = true
        abortController.abort()
      }, 13_000)

      setSearchStateByCountry((current) => ({
        ...current,
        [country]: { status: 'loading', results: [] },
      }))

      void fetch(`/api/app-store-icon?query=${encodeURIComponent(trimmedTitle)}&country=${country}`, {
        signal: abortController.signal,
      })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error('search-failed')
        }

        const payload = (await response.json()) as AppStoreSearchPayload

        if (requestId !== requestIdRef.current) {
          return
        }

        const results = payload.results ?? []

        setSearchStateByCountry((current) => ({
          ...current,
          [country]: {
            status: payload.ok && results.length > 0 ? 'success' : 'empty',
            results: payload.ok ? results : [],
          },
        }))
      })
      .catch(() => {
        if (requestId !== requestIdRef.current || (abortController.signal.aborted && !didTimeout)) {
          return
        }

        setSearchStateByCountry((current) => ({
          ...current,
          [country]: {
            status: 'error',
            results: [],
          },
        }))
      })
      .finally(() => window.clearTimeout(requestTimeout))
    }, 250)

    return () => {
      window.clearTimeout(searchTimer)
      abortController.abort()
    }
  }, [activeTab, country, trimmedTitle])

  function handleCustomIconChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]

    if (!file) {
      return
    }

    if (selectedFilePreview?.startsWith('blob:')) {
      URL.revokeObjectURL(selectedFilePreview)
    }

    const nextPreview = URL.createObjectURL(file)
    setSelectedIconFile(file)
    setSelectedFilePreview(nextPreview)
    setSelectedIconUrl(undefined)
  }

  async function handleSave() {
    if (isSubmitting) {
      return
    }

    setIsSubmitting(true)

    if (selectedIconFile && selectedFilePreview) {
      try {
        await onSave({ iconFile: selectedIconFile, previewSrc: selectedFilePreview, iconSource: 'custom' })
      } finally {
        setIsSubmitting(false)
      }
      return
    }

    if (selectedIconUrl) {
      try {
        await onSave({ iconUrl: selectedIconUrl, previewSrc: selectedIconUrl, iconSource: 'appstore' })
      } finally {
        setIsSubmitting(false)
      }
      return
    }

    setIsSubmitting(false)
  }

  return (
    <motion.div
      className="modal-backdrop"
      role="presentation"
      {...getModalBackdropAnimation(shouldReduceMotion)}
      transition={{ duration: shouldReduceMotion ? 0.18 : 0.26, ease: MODAL_EASE }}
    >
      <motion.section
        className="add-url-modal icon-settings-modal"
        aria-labelledby={titleId}
        {...getCenteredModalAnimation(shouldReduceMotion)}
        transition={{ duration: shouldReduceMotion ? 0.18 : MODAL_DURATION, ease: MODAL_EASE }}
      >
        <div className="modal-header icon-settings-header">
          <h2 id={titleId}>Настроить иконку</h2>
          <button className="modal-close" type="button" aria-label="Закрыть" onClick={onClose}>
            <X size={18} weight="bold" />
          </button>
        </div>

        <p className="icon-settings-caption">
          <MagnifyingGlass size={13} weight="bold" aria-hidden="true" />
          <span>Поиск иконки для названия:</span>
        </p>
        <input
          className="modal-input icon-settings-name-input"
          value={searchTitle}
          onChange={(event) => setSearchTitle(event.target.value)}
          placeholder="Название"
          aria-label="Название для поиска иконки"
          autoComplete="off"
        />

        <div className="icon-settings-tabs" role="tablist" aria-label="Выбор источника иконки">
          <button
            type="button"
            className={activeTab === 'appstore' ? 'icon-settings-tab is-active' : 'icon-settings-tab'}
            onClick={() => setActiveTab('appstore')}
          >
            <MagicWand size={12} weight="fill" aria-hidden="true" />
            <span>AppStore</span>
          </button>
          <button
            type="button"
            className={activeTab === 'custom' ? 'icon-settings-tab is-active' : 'icon-settings-tab'}
            onClick={() => setActiveTab('custom')}
          >
            <ImageSquare size={12} weight="fill" aria-hidden="true" />
            <span>Своя иконка</span>
          </button>
          <button
            type="button"
            className="icon-settings-tab is-disabled"
            disabled
            aria-disabled="true"
            title="Скоро"
          >
            <MagnifyingGlass size={12} weight="bold" aria-hidden="true" />
            <span>Глобальный поиск</span>
          </button>
        </div>

        {activeTab === 'appstore' ? (
          <section className="icon-settings-appstore">
            <div className="icon-settings-country">
              <button
                type="button"
                className={country === 'us' ? 'icon-country-button is-active' : 'icon-country-button'}
                onClick={() => setCountry('us')}
              >
                USA
              </button>
              <button
                type="button"
                className={country === 'ru' ? 'icon-country-button is-active' : 'icon-country-button'}
                onClick={() => setCountry('ru')}
              >
                RU
              </button>
            </div>

            <div className="icon-settings-results">
              {!trimmedTitle ? (
                <p className="icon-results-text">Введите название для поиска</p>
              ) : null}

              {trimmedTitle && (selectedCountryState.status === 'loading' || selectedCountryState.status === 'idle') ? (
                <>
                  <p className="icon-results-text">
                    <MagnifyingGlass size={13} weight="bold" aria-hidden="true" />
                    <span>Идёт поиск…</span>
                  </p>
                  <div className="icon-results-grid">
                    {Array.from({ length: 15 }).map((_, index) => (
                      <span className="icon-result-skeleton" key={index} />
                    ))}
                  </div>
                </>
              ) : null}

              {selectedCountryState.status === 'success' ? (
                <>
                  <p className="icon-results-text">Найдено подходящих результатов: {sortedResults.length}</p>
                  <div className="icon-results-grid">
                    {sortedResults.map((result) => (
                      <button
                        type="button"
                        key={`${result.appUrl}-${result.iconUrl}`}
                        className={
                          selectedIconUrl === result.iconUrl
                            ? 'icon-result-button is-selected'
                            : 'icon-result-button'
                        }
                        onClick={() => {
                          setSelectedIconUrl(result.iconUrl)
                          setSelectedIconFile(undefined)
                          setSelectedFilePreview(undefined)
                        }}
                      >
                        <img src={result.iconUrl} alt={result.title} />
                      </button>
                    ))}
                  </div>
                </>
              ) : null}

              {selectedCountryState.status === 'empty' ? <p className="icon-results-text">Найдено подходящих результатов: 0</p> : null}

              {selectedCountryState.status === 'error' ? (
                <p className="icon-results-text">Не удалось выполнить поиск</p>
              ) : null}
            </div>
          </section>
        ) : null}

        {activeTab === 'global' ? (
          <section className="icon-settings-appstore">
            <div className="icon-settings-results">
              <p className="icon-results-text">Новый глобальный поиск появится здесь позже</p>
            </div>
          </section>
        ) : null}

        {activeTab === 'custom' ? (
          <section className="icon-settings-custom">
            <label className="icon-custom-upload" htmlFor={fileId}>
              <input
                id={fileId}
                className="icon-picker-input"
                type="file"
                accept="image/*"
                onChange={handleCustomIconChange}
              />
              {selectedFilePreview ? (
                <img className="icon-custom-preview" src={selectedFilePreview} alt="" />
              ) : (
                <span className="icon-custom-placeholder">
                  <ImageSquare size={28} weight="fill" />
                </span>
              )}
            </label>
          </section>
        ) : null}

        <div className="modal-actions icon-settings-actions">
          <button className="modal-button modal-button-secondary" type="button" onClick={onClose}>
            Отмена
          </button>
          <button
            className="modal-button modal-button-primary"
            type="button"
            disabled={!canSave || isSubmitting}
            onClick={() => {
              void handleSave()
            }}
          >
            Сохранить
          </button>
        </div>
      </motion.section>
    </motion.div>
  )
}
