import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { X } from '@phosphor-icons/react'
import type { IconCustomization } from '../../types/space'
import { DEFAULT_ICON_CUSTOMIZATION, normalizeHexColor, normalizeIconCustomization } from '../../lib/iconCustomization'
import { CustomizableIcon } from '../ui/CustomizableIcon'
import { Switch } from '../ui/Switch'
import { ModalPortal } from './ModalPortal'
import {
  MODAL_DURATION,
  MODAL_EASE,
  getCenteredModalAnimation,
  getModalBackdropAnimation,
} from './modalMotion'
import './AddUrlModal.css'
import './SettingsWindow.css'
import './LauneyLabsModal.css'

type LauneyLabsTab = 'background' | 'volume'
import { hexToPalettePoint, palettePointToHex, parseColorValue, formatColorValue, type LauneyLabsColorFormat } from './labsColor'

// Keep the volume controls in the implementation, but hide this experimental
// section while the icon rendering path is being profiled.
const SHOW_VOLUME_SECTION = false

interface LauneyLabsSliderProps {
  ariaLabel: string
  value: number
  min: number
  max: number
  step?: number
  snapTo?: number
  onChange: (value: number) => void
}

interface LauneyLabsModalProps {
  isOpen: boolean
  iconSrc: string | undefined
  title: string
  initialValue?: IconCustomization
  onClose: () => void
  onSave: (value: IconCustomization) => void
}

export function LauneyLabsModal({
  isOpen,
  iconSrc,
  title,
  initialValue,
  onClose,
  onSave,
}: LauneyLabsModalProps) {
  const titleId = useId()
  const shouldReduceMotion = Boolean(useReducedMotion())
  const paletteRef = useRef<HTMLButtonElement | null>(null)
  const [draft, setDraft] = useState(() => normalizeIconCustomization(initialValue))
  const [colorFormat, setColorFormat] = useState<LauneyLabsColorFormat>('hex')
  const [colorInput, setColorInput] = useState(() => normalizeIconCustomization(initialValue).backgroundColor)
  const [palettePoint, setPalettePoint] = useState(() =>
    hexToPalettePoint(normalizeIconCustomization(initialValue).backgroundColor),
  )
  const [activeTab, setActiveTab] = useState<LauneyLabsTab>('background')

  useEffect(() => {
    const normalized = normalizeIconCustomization(initialValue)
    setDraft(normalized)
    setColorInput(formatColorValue(normalized.backgroundColor, colorFormat))
    setPalettePoint(hexToPalettePoint(normalized.backgroundColor))
    setActiveTab('background')
  }, [initialValue, isOpen])

  function updateBackgroundColor(nextColor: string, syncPalette = true, syncInput = true) {
    const normalizedColor = normalizeHexColor(nextColor)

    if (!normalizedColor) {
      return
    }

    setDraft((current) => ({
      ...current,
      backgroundColor: normalizedColor,
    }))
    if (syncInput) {
      setColorInput(formatColorValue(normalizedColor, colorFormat))
    }
    if (syncPalette) {
      setPalettePoint(hexToPalettePoint(normalizedColor))
    }
  }

  function updateColorInput(nextValue: string) {
    setColorInput(nextValue)
    const normalizedColor = parseColorValue(nextValue, colorFormat)

    if (!normalizedColor) {
      return
    }

    updateBackgroundColor(normalizedColor)
  }

  function updateColorFormat(nextFormat: LauneyLabsColorFormat) {
    setColorFormat(nextFormat)
    setColorInput(formatColorValue(draft.backgroundColor, nextFormat))
  }

  function updatePaletteFromPointer(event: ReactPointerEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const nextX = clamp((event.clientX - rect.left) / rect.width, 0, 1)
    const nextY = clamp((event.clientY - rect.top) / rect.height, 0, 1)
    const nextColor = palettePointToHex(nextX, nextY)

    setPalettePoint({ x: nextX, y: nextY })
    updateBackgroundColor(nextColor, false)
  }

  function handlePalettePointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    updatePaletteFromPointer(event)
  }

  function handlePalettePointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return
    }

    updatePaletteFromPointer(event)
  }

  function handleSave() {
    onSave(normalizeIconCustomization(draft))
  }

  function updatePercentSetting(key: 'volumeAlpha' | 'edgeAlpha', value: number) {
    setDraft((current) => ({
      ...current,
      [key]: clamp(value, 0, 100),
    }))
  }

  function updateEdgeThickness(value: number) {
    setDraft((current) => ({
      ...current,
      edgeThickness: clampDecimal(value, 0, 3, 1),
    }))
  }

  return (
    <ModalPortal>
      <AnimatePresence>
        {isOpen && iconSrc ? (
          <motion.div
            className="modal-backdrop"
            role="presentation"
            {...getModalBackdropAnimation(shouldReduceMotion)}
            transition={{ duration: shouldReduceMotion ? 0.18 : 0.26, ease: MODAL_EASE }}
          >
            <motion.section
              className="add-url-modal launey-labs-modal"
              aria-labelledby={titleId}
              {...getCenteredModalAnimation(shouldReduceMotion)}
              transition={{ duration: shouldReduceMotion ? 0.18 : MODAL_DURATION, ease: MODAL_EASE }}
            >
              <div className="modal-header launey-labs-header">
                <h2 id={titleId}>Launey Labs</h2>
                <button className="modal-close" type="button" aria-label="Закрыть" onClick={onClose}>
                  <X size={18} weight="bold" />
                </button>
              </div>

              <div className="launey-labs-layout">
                <section className="launey-labs-preview-card">
                <div className="launey-labs-preview-content">
                  <p className="launey-labs-description">
                    Персонализируйте иконку, настроив её внешний вид под свои предпочтения.
                  </p>

                  <div className="launey-labs-preview-row" aria-hidden="true">
                    <span className="launey-labs-ghost-column">
                      <span className="launey-labs-ghost-preview" />
                      <span className="launey-labs-ghost-title" />
                    </span>
                    <div className="launey-labs-active-preview">
                      <CustomizableIcon
                        className="launey-labs-icon"
                        src={iconSrc}
                        customization={draft}
                        loading="eager"
                        decoding="sync"
                      />
                      <span className="launey-labs-icon-title">{title.trim() || 'Name URL'}</span>
                    </div>
                    <span className="launey-labs-ghost-column">
                      <span className="launey-labs-ghost-preview" />
                      <span className="launey-labs-ghost-title" />
                    </span>
                  </div>

                  <label className="launey-labs-slider launey-labs-icon-size-slider">
                    <span>Размер иконки</span>
                    <LauneyLabsSlider
                      ariaLabel="Размер иконки"
                      min={50}
                      max={120}
                      value={draft.scale}
                      onChange={(nextValue) =>
                        setDraft((current) => ({
                          ...current,
                          scale: nextValue,
                        }))
                      }
                    />
                  </label>
                </div>

                <div className="modal-actions launey-labs-actions">
                  <button className="modal-button modal-button-primary" type="button" onClick={handleSave}>
                    Сохранить
                  </button>
                </div>
                </section>

                <div className="launey-labs-settings-column">
                  <div className="launey-labs-tabs" role="tablist" aria-label="Настройки иконки">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'background'}
                    className={activeTab === 'background' ? 'icon-settings-tab is-active' : 'icon-settings-tab'}
                    onClick={() => setActiveTab('background')}
                  >
                    Подложка
                  </button>
                  {SHOW_VOLUME_SECTION ? (
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'volume'}
                      className={activeTab === 'volume' ? 'icon-settings-tab is-active' : 'icon-settings-tab'}
                      onClick={() => setActiveTab('volume')}
                    >
                      Объёмность
                    </button>
                  ) : null}
                  </div>

                  <section className="launey-labs-settings-card">

                {activeTab === 'background' ? (
                  <div className="launey-labs-tab-panel">
                    <div className="launey-labs-control-row launey-labs-panel-heading">
                      <span>Активировать подложку</span>
                      <Switch
                        checked={draft.hasBackground}
                        ariaLabel="Активировать подложку"
                        onChange={(hasBackground) =>
                          setDraft((current) => ({
                            ...current,
                            hasBackground,
                          }))
                        }
                      />
                    </div>

                    <div
                      className={
                        draft.hasBackground
                          ? 'launey-labs-color-label'
                          : 'launey-labs-color-label is-disabled'
                      }
                    >
                      <span>Цвет подложки</span>
                      <button
                        ref={paletteRef}
                        className={
                          draft.hasBackground
                            ? 'launey-labs-color-palette'
                            : 'launey-labs-color-palette is-disabled'
                        }
                        type="button"
                        aria-label="Выбрать цвет подложки"
                        disabled={!draft.hasBackground}
                        onPointerDown={handlePalettePointerDown}
                        onPointerMove={handlePalettePointerMove}
                      >
                        <span
                          className="launey-labs-color-thumb"
                          style={{
                            left: `${palettePoint.x * 100}%`,
                            top: `${palettePoint.y * 100}%`,
                          }}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                    <label
                      className={
                        draft.hasBackground
                          ? 'launey-labs-hex-label'
                          : 'launey-labs-hex-label is-disabled'
                      }
                    >
                      <span>Цвет</span>
                      <span className="launey-labs-color-format" role="group" aria-label="Формат цвета">
                        <button
                          type="button"
                          aria-pressed={colorFormat === 'hex'}
                          disabled={!draft.hasBackground}
                          onClick={() => updateColorFormat('hex')}
                        >
                          HEX
                        </button>
                        <button
                          type="button"
                          aria-pressed={colorFormat === 'rgb'}
                          disabled={!draft.hasBackground}
                          onClick={() => updateColorFormat('rgb')}
                        >
                          RGB
                        </button>
                        <button
                          type="button"
                          aria-pressed={colorFormat === 'hsb'}
                          disabled={!draft.hasBackground}
                          onClick={() => updateColorFormat('hsb')}
                        >
                          HSB
                        </button>
                      </span>
                      <input
                        className={
                          draft.hasBackground
                            ? 'modal-input launey-labs-hex-input'
                            : 'modal-input launey-labs-hex-input is-disabled'
                        }
                        value={colorInput}
                        onChange={(event) => updateColorInput(event.target.value)}
                        placeholder={formatColorValue(DEFAULT_ICON_CUSTOMIZATION.backgroundColor, colorFormat)}
                        disabled={!draft.hasBackground}
                        spellCheck={false}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="launey-labs-tab-panel">
                    <div className="launey-labs-setting-group">
                      <span className="launey-labs-setting-label">Прозрачность затемнения</span>
                      <div className="launey-labs-slider-stepper-row">
                        <label className="launey-labs-slider launey-labs-volume-slider">
                          <LauneyLabsSlider
                            ariaLabel="Прозрачность затемнения"
                            min={0}
                            max={100}
                            value={draft.volumeAlpha}
                            onChange={(nextValue) => updatePercentSetting('volumeAlpha', nextValue)}
                          />
                        </label>
                        <div className="launey-labs-stepper" aria-label="Прозрачность затемнения">
                          <button
                            type="button"
                            onClick={() => updatePercentSetting('volumeAlpha', draft.volumeAlpha - 1)}
                            aria-label="Уменьшить прозрачность затемнения"
                          >
                            -
                          </button>
                          <span>{draft.volumeAlpha}%</span>
                          <button
                            type="button"
                            onClick={() => updatePercentSetting('volumeAlpha', draft.volumeAlpha + 1)}
                            aria-label="Увеличить прозрачность затемнения"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="launey-labs-setting-group">
                      <span className="launey-labs-setting-label">Расположение затемнения</span>
                      <div className="launey-labs-segmented" role="group" aria-label="Расположение затемнения">
                        <button
                          type="button"
                          aria-pressed={draft.volumePlacement === 'below'}
                          onClick={() => setDraft((current) => ({ ...current, volumePlacement: 'below' }))}
                        >
                          Под картинкой
                        </button>
                        <button
                          type="button"
                          aria-pressed={draft.volumePlacement === 'above'}
                          onClick={() => setDraft((current) => ({ ...current, volumePlacement: 'above' }))}
                        >
                          Над картинкой
                        </button>
                      </div>
                    </div>

                    <div className="launey-labs-setting-group">
                      <span className="launey-labs-setting-label">Яркость обводки</span>
                      <div className="launey-labs-slider-stepper-row">
                        <label className="launey-labs-slider launey-labs-volume-slider">
                          <LauneyLabsSlider
                            ariaLabel="Яркость обводки"
                            min={0}
                            max={100}
                            value={draft.edgeAlpha}
                            onChange={(nextValue) => updatePercentSetting('edgeAlpha', nextValue)}
                          />
                        </label>
                        <div className="launey-labs-stepper" aria-label="Яркость обводки">
                          <button
                            type="button"
                            onClick={() => updatePercentSetting('edgeAlpha', draft.edgeAlpha - 1)}
                            aria-label="Уменьшить яркость обводки"
                          >
                            -
                          </button>
                          <span>{draft.edgeAlpha}%</span>
                          <button
                            type="button"
                            onClick={() => updatePercentSetting('edgeAlpha', draft.edgeAlpha + 1)}
                            aria-label="Увеличить яркость обводки"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="launey-labs-setting-group">
                      <span className="launey-labs-setting-label">Толщина обводки</span>
                      <div className="launey-labs-slider-stepper-row">
                        <label className="launey-labs-slider launey-labs-volume-slider">
                          <LauneyLabsSlider
                            ariaLabel="Толщина обводки"
                            min={0}
                            max={3}
                            step={0.1}
                            value={draft.edgeThickness}
                            onChange={(nextValue) => updateEdgeThickness(nextValue)}
                          />
                        </label>
                        <div className="launey-labs-stepper" aria-label="Толщина обводки">
                          <button
                            type="button"
                            onClick={() => updateEdgeThickness(draft.edgeThickness - 0.1)}
                            aria-label="Уменьшить толщину обводки"
                          >
                            -
                          </button>
                          <span>{draft.edgeThickness.toFixed(1)}</span>
                          <button
                            type="button"
                            onClick={() => updateEdgeThickness(draft.edgeThickness + 0.1)}
                            aria-label="Увеличить толщину обводки"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                  </section>
                </div>
              </div>

            </motion.section>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </ModalPortal>
  )
}

export function LauneyLabsSlider({ ariaLabel, value, min, max, step = 1, snapTo, onChange }: LauneyLabsSliderProps) {
  const sliderRef = useRef<HTMLDivElement | null>(null)
  const progress = clamp((value - min) / (max - min), 0, 1)

  function getValueFromPointer(clientX: number) {
    const rect = sliderRef.current?.getBoundingClientRect()

    if (!rect) {
      return value
    }

    const nextProgress = clamp((clientX - rect.left) / rect.width, 0, 1)
    const rawValue = min + nextProgress * (max - min)
    if (snapTo !== undefined && Math.abs(rawValue - snapTo) <= (max - min) * 0.035) return snapTo
    return snapSliderValue(rawValue, min, max, step)
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    onChange(getValueFromPointer(event.clientX))
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return
    }

    onChange(getValueFromPointer(event.clientX))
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
      className="launey-labs-slider-control"
      role="slider"
      tabIndex={0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      style={{ '--launey-slider-fill': `${progress * 100}%` } as CSSProperties}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onKeyDown={handleKeyDown}
    >
      <span className="launey-labs-slider-fill" aria-hidden="true">
        <span className="launey-labs-slider-thumb" />
      </span>
    </div>
  )
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function clampDecimal(value: number, min: number, max: number, decimals: number) {
  const factor = 10 ** decimals
  return Math.round(clamp(value, min, max) * factor) / factor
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
