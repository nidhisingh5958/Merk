import { useEffect, useRef, useState } from 'react';
import { onHostMessage } from '../vscodeApi';

export interface HostCommandHandlers {
  onFocusNode?: (nodeId: string) => void;
  onShowDependencyNeighborhood?: (nodeId: string, direction: 'incoming' | 'outgoing') => void;
  onResetFilters?: () => void;
  /** "Merk: Ask Merk" command (task section 8) fired from the Command
   * Palette while Merk is already open. */
  onOpenAskMerk?: () => void;
}

/**
 * Listens for the host-initiated navigation messages behind VS Code
 * commands and Current File Highlighting (task sections 8/9): a command
 * fired from the Command Palette (or another editor action) while Merk is
 * already open needs to reach into whichever mode is relevant, which is
 * why this lives at MerkWorkspace's level rather than inside either mode
 * view — only MerkWorkspace can switch modes.
 *
 * `host:activeFileChanged` is tracked as plain state here (both modes
 * read it directly, to render whatever the current-file highlight looks
 * like in that mode); the other three are one-shot actions delivered via
 * `handlers`, read through a ref so the effect subscribes exactly once.
 */
export function useHostCommands(handlers: HostCommandHandlers): {
  activeFileNodeId: string | null;
} {
  const [activeFileNodeId, setActiveFileNodeId] = useState<string | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    return onHostMessage((message) => {
      switch (message.type) {
        case 'host:activeFileChanged':
          setActiveFileNodeId(message.nodeId);
          return;
        case 'host:focusNode':
          handlersRef.current.onFocusNode?.(message.nodeId);
          return;
        case 'host:showDependencyNeighborhood':
          handlersRef.current.onShowDependencyNeighborhood?.(message.nodeId, message.direction);
          return;
        case 'host:resetFilters':
          handlersRef.current.onResetFilters?.();
          return;
        case 'host:openAskMerk':
          handlersRef.current.onOpenAskMerk?.();
          return;
        default:
          return;
      }
    });
  }, []);

  return { activeFileNodeId };
}
