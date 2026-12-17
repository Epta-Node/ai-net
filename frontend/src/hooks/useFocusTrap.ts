import { useEffect, useRef } from 'react'

const FOCUSABLE_SELECTORS =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), iframe, summary, [tabindex]:not([tabindex="-1"])'

/**
 * Open traps, innermost last. Only the top one handles keys and focus, so a
 * dialog opened from another dialog does not fight its parent (#1024).
 */
const trapStack: HTMLElement[] = []

function focusableIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTORS))
}

export function useFocusTrap<T extends HTMLElement = HTMLElement>(active = true) {
  const containerRef = useRef<T | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!active) return

    previousFocusRef.current = document.activeElement as HTMLElement

    const container = containerRef.current
    if (!container) return

    trapStack.push(container)
    const isTop = () => trapStack[trapStack.length - 1] === container

    const initial = focusableIn(container)
    if (initial.length > 0) {
      initial[0].focus()
    } else {
      // Nothing to land on yet: hold focus on the dialog itself.
      if (!container.hasAttribute('tabindex')) container.setAttribute('tabindex', '-1')
      container.focus()
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !isTop()) return

      const focusable = focusableIn(container)
      if (focusable.length === 0) {
        e.preventDefault()
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      const current = document.activeElement

      // Focus slipped out (e.g. a click on the page behind): bring it back.
      if (!current || !container.contains(current)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
        return
      }

      if (e.shiftKey) {
        if (current === first || current === container) {
          e.preventDefault()
          last.focus()
        }
      } else if (current === last) {
        e.preventDefault()
        first.focus()
      }
    }

    // Covers focus moved by means other than Tab (screen-reader virtual
    // cursor, programmatic focus from content behind the dialog).
    const handleFocusIn = (e: FocusEvent) => {
      if (!isTop()) return
      const target = e.target as Node | null
      if (target && !container.contains(target)) {
        const focusable = focusableIn(container)
        ;(focusable[0] ?? container).focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('focusin', handleFocusIn)

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('focusin', handleFocusIn)
      const index = trapStack.lastIndexOf(container)
      if (index !== -1) trapStack.splice(index, 1)
      previousFocusRef.current?.focus()
    }
  }, [active])

  return containerRef
}
