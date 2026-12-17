import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'object',
  'embed',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(', ');

function isVisibleElement(el: HTMLElement): boolean {
  if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') return false;
  return el.getClientRects().length > 0;
}

export function getFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => isVisibleElement(el));
}

export interface UseDialogFocusOptions {
  isOpen: boolean;
  onClose: () => void;
  containerRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
  restoreFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * Accessible dialog & popover focus manager:
 * - Captures previously focused element before opening
 * - Moves focus into the dialog on open (to initialFocusRef, first focusable, or container)
 * - Traps Tab / Shift+Tab navigation inside the dialog
 * - Closes on Escape (stopping propagation so nested dialogs don't leak)
 * - Restores focus to restoreFocusRef or previously focused element on close
 */
export function useDialogFocus({
  isOpen,
  onClose,
  containerRef,
  initialFocusRef,
  restoreFocusRef,
}: UseDialogFocusOptions): void {
  const previousFocusedRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;

    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousFocusedRef.current = previouslyFocused;

    const rafId = window.requestAnimationFrame(() => {
      const container = containerRef.current;
      if (!container) return;

      const preferred = initialFocusRef?.current;
      if (preferred && container.contains(preferred) && isVisibleElement(preferred)) {
        preferred.focus();
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        if (!container.hasAttribute('tabindex')) {
          container.setAttribute('tabindex', '-1');
        }
        container.focus();
      }
    });

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') return;
      const container = containerRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || !container.contains(active) || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || !container.contains(active) || active === last) {
        e.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown, true);

      const targetToRestore =
        restoreFocusRef?.current && restoreFocusRef.current.isConnected
          ? restoreFocusRef.current
          : previousFocusedRef.current && previousFocusedRef.current.isConnected
            ? previousFocusedRef.current
            : null;

      if (targetToRestore) {
        window.requestAnimationFrame(() => {
          if (targetToRestore.isConnected) {
            targetToRestore.focus();
          }
        });
      }
    };
  }, [isOpen, containerRef, initialFocusRef, restoreFocusRef]);
}
