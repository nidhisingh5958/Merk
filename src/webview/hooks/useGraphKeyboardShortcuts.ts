import { useEffect, useRef } from 'react';

export interface GraphKeyboardShortcutHandlers {
  onFitView?: () => void;
  onClearSelection?: () => void;
  onOpenSelected?: () => void;
  onResetFilters?: () => void;
  /** "Ask Merk about the selected file" (Part 9, task section 8's
   * keyboard-shortcut requirement). Omitted (rather than a no-op) when
   * nothing is selected, so the shortcut simply does nothing in that
   * case instead of opening a contextless panel from a keystroke. */
  onAskMerk?: () => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;
}

/**
 * Graph-local keyboard shortcuts (task section 18): F = Fit View,
 * Escape = clear selection, Enter = open the selected file, R = reset
 * filters, A = Ask Merk about the selected file (Part 9). Deliberately
 * plain `window` keydown handling inside the
 * webview, *not* VS Code keybindings (contributes.keybindings) — single
 * letters like these would clash with ordinary typing and every other use
 * of the same keys throughout the editor if registered globally, which is
 * exactly what the task says to avoid. Ignored while a text input has
 * focus (so typing "r" while searching doesn't reset filters) and while
 * any modifier key is held (so it never shadows a real VS Code shortcut
 * that happens to share a letter, e.g. Cmd+F).
 *
 * The handlers object is read via a ref rather than being an effect
 * dependency, so the listener is attached exactly once per mount instead
 * of being torn down and re-added on every render.
 */
export function useGraphKeyboardShortcuts(handlers: GraphKeyboardShortcutHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isTypingTarget(event.target) || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const current = handlersRef.current;
      switch (event.key) {
        case 'f':
        case 'F':
          current.onFitView?.();
          break;
        case 'Escape':
          current.onClearSelection?.();
          break;
        case 'Enter':
          current.onOpenSelected?.();
          break;
        case 'r':
        case 'R':
          current.onResetFilters?.();
          break;
        case 'a':
        case 'A':
          if (!current.onAskMerk) return;
          current.onAskMerk();
          break;
        default:
          return;
      }
      event.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
