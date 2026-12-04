import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import './modalMaterial.css'

interface ModalPortalProps {
  children: ReactNode
}

export function ModalPortal({ children }: ModalPortalProps) {
  if (typeof document === 'undefined') {
    return null
  }

  const modalRoot = document.getElementById('modal-root') ?? document.body

  return createPortal(<PreparedModalLayer>{children}</PreparedModalLayer>, modalRoot)
}

function PreparedModalLayer({ children }: ModalPortalProps) {
  const layerRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const layer = layerRef.current

    if (!layer) {
      return
    }

    function isVisible(element: HTMLElement) {
      const style = window.getComputedStyle(element)
      return element.getClientRects().length > 0 && style.display !== 'none' && style.visibility !== 'hidden' && style.pointerEvents !== 'none'
    }

    function handleKeyboard(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'Enter' && event.key !== 'Escape') return

      const layers = Array.from(document.querySelectorAll<HTMLElement>('.modal-portal-layer'))
        .filter((item) => Array.from(item.querySelectorAll<HTMLElement>('.modal-backdrop, [role="dialog"]')).some(isVisible))
      if (layers.at(-1) !== layer) return

      const containers = Array.from(layer.querySelectorAll<HTMLElement>('.modal-backdrop, [role="dialog"]')).filter(isVisible)
      const scope = containers.at(-1)
      if (!scope) return
      const target = event.target instanceof HTMLElement ? event.target : null

      if (event.key === 'Enter') {
        if (target?.closest('textarea, select, button, a, [contenteditable="true"], [role="combobox"], [role="listbox"]')) return
        const buttons = Array.from(scope.querySelectorAll<HTMLButtonElement>('button.modal-button-primary'))
          .filter((button) => !button.disabled && isVisible(button))
        if (buttons.length !== 1) return
        event.preventDefault()
        event.stopImmediatePropagation()
        buttons[0].click()
        return
      }

      const buttons = Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).filter((button) => !button.disabled && isVisible(button))
      const close = buttons.find((button) => button.classList.contains('modal-close') || button.getAttribute('aria-label') === 'Закрыть')
        ?? buttons.find((button) => button.textContent?.trim() === 'Отмена')
      if (!close) return
      event.preventDefault()
      event.stopImmediatePropagation()
      close.click()
    }

    document.addEventListener('keydown', handleKeyboard)

    const pendingFrames = new Map<Element, [number, number | null]>()

    function prepareBackdrop(backdrop: Element) {
      if (pendingFrames.has(backdrop)) {
        return
      }

      backdrop.classList.add('modal-layer-preparing')

      const surfaces = backdrop.querySelectorAll<HTMLElement>(
        '.modal-surface, .add-url-modal, .add-link-flow, .settings-window, .folder-modal',
      )

      // Force style and geometry resolution while the layer is still effectively invisible.
      surfaces.forEach((surface) => {
        void surface.offsetWidth
        void window.getComputedStyle(surface).backdropFilter
      })

      const firstFrame = window.requestAnimationFrame(() => {
        surfaces.forEach((surface) => {
          void window.getComputedStyle(surface).backdropFilter
        })

        const secondFrame = window.requestAnimationFrame(() => {
          backdrop.classList.remove('modal-layer-preparing')
          pendingFrames.delete(backdrop)
        })

        pendingFrames.set(backdrop, [firstFrame, secondFrame])
      })

      pendingFrames.set(backdrop, [firstFrame, null])
    }

    function prepareAddedNode(node: Node) {
      if (!(node instanceof Element)) {
        return
      }

      if (node.matches('.modal-backdrop')) {
        prepareBackdrop(node)
      }

      node.querySelectorAll('.modal-backdrop').forEach(prepareBackdrop)
    }

    layer.childNodes.forEach(prepareAddedNode)

    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach(prepareAddedNode)
      })
    })

    observer.observe(layer, { childList: true, subtree: true })

    return () => {
      document.removeEventListener('keydown', handleKeyboard)
      observer.disconnect()
      pendingFrames.forEach(([firstFrame, secondFrame], backdrop) => {
        window.cancelAnimationFrame(firstFrame)
        if (secondFrame !== null) {
          window.cancelAnimationFrame(secondFrame)
        }
        backdrop.classList.remove('modal-layer-preparing')
      })
      pendingFrames.clear()
    }
  }, [])

  return (
    <div ref={layerRef} className="modal-portal-layer">
      {children}
    </div>
  )
}
