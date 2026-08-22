import { useCallback, useState } from 'react';
import type { ScanResult } from '../../scanner/types';
import { useHostCommands } from '../hooks/useHostCommands';
import type { DependencyExternalFocus } from './dependencies/DependencyGraphView';
import { DependencyGraphView } from './dependencies/DependencyGraphView';
import { GraphView, type StructureExternalFocus } from './GraphView';
import { ModeSwitcher, type ViewMode } from './ModeSwitcher';

interface MerkWorkspaceProps {
  tree: ScanResult;
}

/**
 * Owns the Structure/Dependencies mode switch, plus (Part 7) the
 * cross-mode coordination that only something above both views can do:
 * VS Code commands and Current File Highlighting arrive here as host
 * messages (useHostCommands) and get turned into mode switches plus a
 * "pending focus" request passed down to whichever view needs it — each
 * view applies its own request once its own data (tree/graph) is ready,
 * so a command fired the instant Merk opens still works correctly.
 *
 * GraphView (Part 4) is rendered completely unmodified in the sense that
 * switching modes never remounts it — toggling visibility via CSS, not
 * unmounting — which is also what makes pan/zoom/filters survive a mode
 * switch "for free" (task section 16).
 *
 * DependencyGraphView is mounted lazily: only once the user switches to
 * Dependency mode for the first time (or a command needs it), which is
 * also the moment useDependencyGraph actually requests analysis. After
 * that first mount it's kept alive (hidden via CSS) so re-visiting
 * Dependencies doesn't re-request analysis for a tree that hasn't changed.
 */
export function MerkWorkspace({ tree }: MerkWorkspaceProps): JSX.Element {
  const [mode, setMode] = useState<ViewMode>('structure');
  const [dependenciesMounted, setDependenciesMounted] = useState(false);
  const [structureFocus, setStructureFocus] = useState<StructureExternalFocus | null>(null);
  const [dependencyFocus, setDependencyFocus] = useState<DependencyExternalFocus | null>(null);
  const [resetNonce, setResetNonce] = useState(0);

  const handleModeChange = useCallback((next: ViewMode): void => {
    setMode(next);
    if (next === 'dependencies') {
      setDependenciesMounted(true);
    }
  }, []);

  const { activeFileNodeId } = useHostCommands({
    onFocusNode: useCallback((nodeId: string) => {
      setMode('structure');
      setStructureFocus({ nodeId, nonce: Date.now() });
    }, []),
    onShowDependencyNeighborhood: useCallback(
      (nodeId: string, direction: 'incoming' | 'outgoing') => {
        setMode('dependencies');
        setDependenciesMounted(true);
        setDependencyFocus({ nodeId, direction, nonce: Date.now() });
      },
      [],
    ),
    onResetFilters: useCallback(() => setResetNonce((n) => n + 1), []),
  });

  return (
    <div className="merk-workspace">
      <ModeSwitcher mode={mode} onChange={handleModeChange} />
      <div className="merk-workspace-body">
        <div className={paneClassName(mode === 'structure')}>
          <GraphView
            tree={tree}
            activeFileNodeId={activeFileNodeId}
            externalFocus={structureFocus}
            resetNonce={resetNonce}
          />
        </div>
        {dependenciesMounted && (
          <div className={paneClassName(mode === 'dependencies')}>
            <DependencyGraphView
              activeFileNodeId={activeFileNodeId}
              externalFocus={dependencyFocus}
              resetNonce={resetNonce}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function paneClassName(visible: boolean): string {
  return visible ? 'merk-mode-pane' : 'merk-mode-pane merk-mode-pane--hidden';
}
