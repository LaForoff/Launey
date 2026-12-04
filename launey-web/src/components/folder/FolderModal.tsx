import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useAnimation, useReducedMotion } from 'framer-motion'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { DotsThreeOutline, X } from '@phosphor-icons/react'
import { UrlTile } from '../tiles/UrlTile'
import type { FolderTile, UrlTile as UrlTileType } from '../../types/space'
import { ModalPortal } from '../widgets/ModalPortal'
import { MODAL_EASE } from '../widgets/modalMotion'
import './FolderModal.css'

interface FolderModalProps {
  folder: FolderTile | null
  isOpen: boolean
  sourceRect: { left: number; top: number; width: number; height: number } | null
  onClose: () => void
  onExitComplete: () => void
  suspendShortcuts?: boolean
  isTemporarilyHidden?: boolean
  onSurfaceClick?: () => void
  onOpenMenu: (folder: FolderTile, rect: DOMRect) => void
  onUrlContextMenu: (tile: UrlTileType, x: number, y: number) => void
  onDeleteItem: (tile: UrlTileType) => void
  onReorderItems: (items: UrlTileType[]) => void
  isEditMode: boolean
  onEditModeChange: (isEditing: boolean) => void
  exitingTileIds?: Set<string>
}

export function FolderModal({
  folder,
  isOpen,
  sourceRect,
  onClose,
  onExitComplete,
  suspendShortcuts = false,
  isTemporarilyHidden = false,
  onSurfaceClick,
  onOpenMenu,
  onUrlContextMenu,
  onDeleteItem,
  onReorderItems,
  isEditMode,
  onEditModeChange,
  exitingTileIds,
}: FolderModalProps) {
  const shouldReduceMotion = Boolean(useReducedMotion())
  const glassAnimation = useAnimation()
  const wasOpen = useRef(false)
  const glassRun = useRef(0)
  const [activeDragId, setActiveDragId] = useState<string | null>(null)
  const [isAnimationSettled, setIsAnimationSettled] = useState(false)
  const contentRef = useRef<HTMLDivElement>(null)
  const [, setViewportVersion] = useState(0)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const sortableIds = useMemo(() => folder?.items.map((item) => item.id) ?? [], [folder?.items])
  const targetRect = getFolderTargetRect()
  const currentGeometry = useRef({ sourceRect, targetRect })
  currentGeometry.current = { sourceRect, targetRect }
  const collapsedRect = getCollapsedRect(sourceRect, targetRect)
  const folderShadow = '0px 0px 50px rgba(0, 0, 0, 0.24)'
  const hiddenFolderShadow = '0px 0px 0px rgba(0, 0, 0, 0)'
  const previewColor = 'rgba(255, 255, 255, 0.172)'
  const expandedColor = 'rgba(255, 255, 255, 0.1)'

  useLayoutEffect(() => {
    const run = ++glassRun.current
    const source = sourceRect ?? targetRect
    if (isOpen && !wasOpen.current) {
      glassAnimation.set({ ...source, borderRadius: 22, opacity: isTemporarilyHidden ? 0.001 : 1 })
      void glassAnimation.start({ ...targetRect, borderRadius: 36, opacity: isTemporarilyHidden ? 0.001 : 1, transition: { duration: shouldReduceMotion ? 0.12 : 0.46, ease: MODAL_EASE } })
    } else if (!isOpen && wasOpen.current) {
      void glassAnimation.start({ ...source, borderRadius: 22, transition: { duration: shouldReduceMotion ? 0.12 : 0.46, ease: MODAL_EASE } }).then(() => { if (glassRun.current === run) glassAnimation.set({ ...targetRect, borderRadius: 36, opacity: 0.001 }) })
    } else if (isOpen) {
      void glassAnimation.start({ ...targetRect, opacity: isTemporarilyHidden ? 0.001 : 1, transition: { duration: 0 } })
    } else {
      glassAnimation.set({ ...targetRect, borderRadius: 36, opacity: 0.001 })
    }
    wasOpen.current = isOpen
  }, [isOpen, isTemporarilyHidden, sourceRect, targetRect.left, targetRect.top, targetRect.width, targetRect.height, shouldReduceMotion, glassAnimation])

  useLayoutEffect(() => {
    if (isOpen) {
      setIsAnimationSettled(false)
    } else if (contentRef.current) {
      contentRef.current.scrollTop = 0
      contentRef.current.style.overflow = 'visible'
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    const updatePosition = () => setViewportVersion((current) => current + 1)
    window.addEventListener('resize', updatePosition)
    return () => window.removeEventListener('resize', updatePosition)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) {
      setActiveDragId(null)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen || suspendShortcuts) {
      return
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isOpen, onClose, suspendShortcuts])

  function handleDragEnd(event: DragEndEvent) {
    setActiveDragId(null)

    if (!folder || !isEditMode || !event.over) {
      return
    }

    const activeId = String(event.active.id)
    const overId = String(event.over.id)

    if (activeId === overId) {
      return
    }

    const oldIndex = folder.items.findIndex((item) => item.id === activeId)
    const newIndex = folder.items.findIndex((item) => item.id === overId)

    if (oldIndex < 0 || newIndex < 0) {
      return
    }

    onReorderItems(arrayMove(folder.items, oldIndex, newIndex))
  }

  return (
    <ModalPortal>
      <motion.div className="folder-glass-prewarm" aria-hidden="true" initial={false} animate={glassAnimation} />
      <AnimatePresence onExitComplete={onExitComplete}>
        {isOpen && folder ? (
          <motion.div
            className="modal-backdrop folder-modal-backdrop"
            role="presentation"
            initial={{ opacity: 1 }} animate={{ opacity: 1 }} exit={{ opacity: 1 }}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                onClose()
              }
            }}
          >
            <motion.div className="folder-modal-dimmer" aria-hidden="true"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              transition={{ duration: shouldReduceMotion ? 0.12 : 0.38, ease: MODAL_EASE }} />
            <motion.section
              className="folder-modal-shell"
              aria-labelledby="folder-modal-title"
              aria-hidden={isTemporarilyHidden || undefined}
              style={{ ...targetRect, visibility: isTemporarilyHidden ? 'hidden' : 'visible' }}
              onClick={(event) => {
                event.stopPropagation()
                onSurfaceClick?.()
              }}
            >
            <motion.div
              className="folder-modal"
              aria-hidden="true"
              style={{ right: 'auto', bottom: 'auto' }}
              initial={shouldReduceMotion ? { left: 0, top: 0, width: targetRect.width, height: targetRect.height, opacity: 0, boxShadow: hiddenFolderShadow } : { ...collapsedRect, borderRadius: 22, opacity: 1, boxShadow: hiddenFolderShadow, backgroundColor: previewColor, borderColor: 'rgba(255, 255, 255, 0.07)' }}
              animate={{ left: 0, top: 0, width: targetRect.width, height: targetRect.height, borderRadius: 36, opacity: 1, boxShadow: folderShadow, backgroundColor: expandedColor, borderColor: 'rgba(255, 255, 255, 0.02)' }}
              variants={{ closing: () => shouldReduceMotion ? { opacity: 0, boxShadow: hiddenFolderShadow } : { ...getCollapsedRect(currentGeometry.current.sourceRect, currentGeometry.current.targetRect), borderRadius: 22, opacity: 1, boxShadow: hiddenFolderShadow, backgroundColor: previewColor, borderColor: 'rgba(255, 255, 255, 0.07)' } }}
              exit="closing"
              transition={{ duration: shouldReduceMotion ? 0.12 : 0.46, ease: MODAL_EASE }}
              onAnimationComplete={() => { if (isOpen) setIsAnimationSettled(true) }}
            >
              <motion.div
                className="folder-modal-material-gradient"
                initial={{ opacity: shouldReduceMotion ? 1 : 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: shouldReduceMotion ? 0.12 : 0.46, ease: MODAL_EASE }}
              />
            </motion.div>
            <motion.div
              className="modal-header folder-modal-header"
              initial={{ opacity: 0, filter: shouldReduceMotion ? 'blur(0px)' : 'blur(4px)' }}
              animate={{ opacity: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, filter: 'blur(0px)', transition: { duration: shouldReduceMotion ? 0.08 : 0.12 } }}
              transition={{ delay: shouldReduceMotion ? 0 : 0.28, duration: shouldReduceMotion ? 0.08 : 0.18, ease: MODAL_EASE }}
            >
              <div className="folder-modal-title-group">
                <h2 id="folder-modal-title">{folder.title}</h2>
              </div>
              <div className="folder-modal-actions">
                <AnimatePresence initial={false} mode="popLayout">
                  {!isEditMode ? (
                    <motion.button
                      key="folder-menu"
                      className="space-settings-button"
                      type="button"
                      aria-label="Открыть меню папки"
                      initial={{
                        opacity: 0,
                        scale: 0.82,
                        filter: 'blur(10px) drop-shadow(0 0 16px rgba(255, 255, 255, 0.12))',
                      }}
                      animate={{
                        opacity: 1,
                        scale: 1,
                        filter: 'blur(0px) drop-shadow(0 0 0 rgba(255, 255, 255, 0))',
                      }}
                      exit={{
                        opacity: 0,
                        scale: 0.82,
                        filter: 'blur(10px) drop-shadow(0 0 16px rgba(255, 255, 255, 0.12))',
                      }}
                      transition={{ duration: 0.24, ease: MODAL_EASE }}
                      onClick={(event) => {
                        event.stopPropagation()
                        onOpenMenu(folder, event.currentTarget.getBoundingClientRect())
                      }}
                    >
                      <DotsThreeOutline size={16} weight="fill" />
                    </motion.button>
                  ) : (
                    <motion.button
                      key="folder-save"
                      className="space-edit-button is-active"
                      type="button"
                      initial={{
                        opacity: 0,
                        filter: 'blur(10px) drop-shadow(0 0 16px rgba(255, 255, 255, 0.12))',
                      }}
                      animate={{
                        opacity: 1,
                        filter: 'blur(0px) drop-shadow(0 0 0 rgba(255, 255, 255, 0))',
                      }}
                      exit={{
                        opacity: 0,
                        filter: 'blur(10px) drop-shadow(0 0 16px rgba(255, 255, 255, 0.12))',
                      }}
                      transition={{ duration: 0.24, ease: MODAL_EASE }}
                      onClick={(event) => {
                        event.stopPropagation()
                        onEditModeChange(false)
                      }}
                    >
                      <span className="space-edit-label">Сохранить</span>
                    </motion.button>
                  )}
                </AnimatePresence>
                <button className="modal-close" type="button" aria-label="Закрыть" onClick={onClose}>
                  <X size={18} weight="bold" />
                </button>
              </div>
            </motion.div>

            <motion.div
              className="folder-modal-content"
              ref={contentRef}
              style={{ overflow: isAnimationSettled ? 'auto' : 'visible' }}
              initial={{ opacity: shouldReduceMotion ? 0 : 1 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: shouldReduceMotion ? 0 : 1 }}
              transition={{ duration: 0.12 }}
            >
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragStart={(event) => setActiveDragId(String(event.active.id))}
                onDragEnd={handleDragEnd}
                onDragCancel={() => setActiveDragId(null)}
              >
                <SortableContext items={sortableIds} strategy={rectSortingStrategy}>
                  <motion.div
                    className="folder-modal-grid"
                  >
                    {folder.items.map((item, index) => (
                      <SortableFolderItem
                        key={item.id}
                        item={item}
                        origin={getItemOrigin(index, folder.items.length, sourceRect, targetRect)}
                        getExitOrigin={() => getItemOrigin(index, folder.items.length, currentGeometry.current.sourceRect, currentGeometry.current.targetRect)}
                        reduceMotion={shouldReduceMotion}
                        isEditMode={isEditMode}
                        isDragging={activeDragId === item.id}
                        isExiting={Boolean(exitingTileIds?.has(item.id))}
                        onContextMenu={onUrlContextMenu}
                        onDelete={() => onDeleteItem(item)}
                      />
                    ))}
                  </motion.div>
                </SortableContext>
              </DndContext>
            </motion.div>
            </motion.section>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </ModalPortal>
  )
}

type FolderRect = { left: number; top: number; width: number; height: number }

function getFolderTargetRect(): FolderRect {
  if (typeof window === 'undefined') return { left: 0, top: 0, width: 601, height: 625 }
  const width = Math.min(601, Math.max(1, window.innerWidth - 32))
  const height = Math.min(625, Math.max(1, window.innerHeight - 32))
  return {
    left: (window.innerWidth - width) / 2,
    top: (window.innerHeight - height) / 2,
    width,
    height,
  }
}

function getCollapsedRect(source: FolderRect | null, target: FolderRect) {
  return source ? { left: source.left - target.left, top: source.top - target.top, width: source.width, height: source.height }
    : { left: 0, top: 0, width: target.width, height: target.height }
}

function getItemOrigin(index: number, count: number, source: FolderRect | null, target: FolderRect) {
  if (!source) return { x: 0, y: 0, scale: 1, opacity: 0 }
  const viewportWidth = typeof window === 'undefined' ? 1024 : window.innerWidth
  const compact = source.width < 70
  const columns = count > 4 ? 3 : 2
  const previewSize = columns === 3 ? (compact ? 15 : 16) : (compact ? 21 : 24)
  const previewGap = columns === 3 ? (compact ? 4 : 4) : (compact ? 6 : 8)
  const previewGridSize = columns * previewSize + (columns - 1) * previewGap
  const iconSize = Math.min(75, Math.max(24, (viewportWidth - 112) / 5))
  const cellWidth = (target.width - 56) / 5
  const destinationX = target.left + 24 + (index % 5 + 0.5) * cellWidth - iconSize / 2
  const destinationY = target.top + 72 + Math.floor(index / 5) * (iconSize + 57)
  const visible = index < columns * columns
  const originX = visible ? source.left + (source.width - previewGridSize) / 2 + (index % columns) * (previewSize + previewGap) : source.left + source.width / 2
  const originY = visible ? source.top + (source.height - previewGridSize) / 2 + Math.floor(index / columns) * (previewSize + previewGap) : source.top + source.height / 2
  return {
    x: originX - destinationX,
    y: originY - destinationY,
    scale: visible ? previewSize / iconSize : 0.01,
    opacity: visible ? 1 : 0,
  }
}


interface SortableFolderItemProps {
  item: UrlTileType
  origin: { x: number; y: number; scale: number; opacity: number }
  getExitOrigin: () => { x: number; y: number; scale: number; opacity: number }
  reduceMotion: boolean
  isEditMode: boolean
  isDragging: boolean
  isExiting: boolean
  onContextMenu: (tile: UrlTileType, x: number, y: number) => void
  onDelete: () => void
}

function SortableFolderItem({
  item,
  origin,
  getExitOrigin,
  reduceMotion,
  isEditMode,
  isDragging,
  isExiting,
  onContextMenu,
  onDelete,
}: SortableFolderItemProps) {
  const { setNodeRef, attributes, listeners, transform, transition } = useSortable({
    id: item.id,
    disabled: !isEditMode || isExiting,
  })

  return (
    <motion.div layout={isEditMode ? 'position' : false} style={{ transformOrigin: '0 0' }}
      initial={reduceMotion ? { opacity: 0 } : origin}
      animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
      variants={{ closing: () => reduceMotion ? { opacity: 0 } : getExitOrigin() }}
      exit="closing"
      transition={{ duration: reduceMotion ? 0.12 : 0.46, ease: MODAL_EASE }}>
      <UrlTile
        tile={item}
        onContextMenu={onContextMenu}
        setDraggableNodeRef={setNodeRef}
        draggableAttributes={attributes}
        draggableListeners={listeners}
        dragStyle={{
          transform: CSS.Transform.toString(transform),
          transition,
          zIndex: isDragging ? 15 : undefined,
        }}
        isDragging={isDragging}
        isExiting={isExiting}
        isJiggleMode={isEditMode && !isDragging}
        suppressClick={isEditMode}
        disableNavigation={isEditMode}
        showDeleteBubble={isEditMode}
        onDeleteRequest={onDelete}
        animateFolderTitle={!reduceMotion}
      />
    </motion.div>
  )
}
