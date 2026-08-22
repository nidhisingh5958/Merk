import { useCallback, useState } from 'react';
import type { ScanResult } from '../../scanner/types';
import { useHostCommands } from '../hooks/useHostCommands';
import { AskMerkPanel, type AskMerkPresetNode } from './ai/AskMerkPanel';
import { ArchitectureView } from './architecture/ArchitectureView';
import type { DependencyExternalFocus } from './dependencies/DependencyGraphView';
import { DependencyGraphView } from './dependencies/DependencyGraphView';
import { GraphView, type LayerHighlightRequest, type StructureExternalFocus } from './GraphView';
import { ModeSwitcher, type ViewMode } from './ModeSwitcher';

interface MerkWorkspaceProps {
  tree: ScanResult;
}

/**
 * Owns the Structure/Dependencies/Architecture mode switch, plus (Part 7,
 * extended in Parts 8/9) the cross-mode coordination that only something
 * above every view can do: VS Code commands and Current File Highlighting
 * arrive here as host messages (useHostCommands) and get turned into mode
 * switches plus a "pending focus" request passed down to whichever view
 * needs it — each view applies its own request once its own data
 * (tree/graph) is ready, so a command fired the instant Merk opens still
 * works correctly.
 *
 * GraphView (Part 4) is rendered completely unmodified in the sense that
 * switching modes never remounts it — toggling visibility via CSS, not
 * unmounting — which is also what makes pan/zoom/filters survive a mode
 * switch "for free" (task section 16).
 *
 * DependencyGraphView and ArchitectureView are both mounted lazily: only
 * once the user switches to that mode for the first time (or a command
 * needs it), which is also the moment each one's own data hook actually
 * requests its analysis. After that first mount each stays alive (hidden
 * via CSS) so re-visiting a mode never re-requests analysis for data that
 * hasn't changed.
 *
 * Ask Merk (Part 9) is rendered here too, alongside the mode panes rather
 * than inside any one of them, since a question can be asked with no
 * selection at all (the toolbar button / Command Palette path) or with a
 * node selected in either Structure or Dependency mode — one panel, one
 * piece of state, regardless of which view opened it.
 */
export function MerkWorkspace({ tree }: MerkWorkspaceProps): JSX.Element {
  const [mode, setMode] = useState<ViewMode>('structure');
  const [dependenciesMounted, setDependenciesMounted] = useState(false);
  const [architectureMounted, setArchitectureMounted] = useState(false);
  const [structureFocus, setStructureFocus] = useState<StructureExternalFocus | null>(null);
  const [dependencyFocus, setDependencyFocus] = useState<DependencyExternalFocus | null>(null);
  const [layerHighlight, setLayerHighlight] = useState<LayerHighlightRequest | null>(null);
  const [resetNonce, setResetNonce] = useState(0);

  const [askMerkOpen, setAskMerkOpen] = useState(false);
  const [askMerkPresetNode, setAskMerkPresetNode] = useState<AskMerkPresetNode | undefined>(
    undefined,
  );

  const handleModeChange = useCallback((next: ViewMode): void => {
    setMode(next);
    if (next === 'dependencies') {
      setDependenciesMounted(true);
    } else if (next === 'architecture') {
      setArchitectureMounted(true);
    }
  }, []);

  const handleOpenAskMerk = useCallback((presetNode?: AskMerkPresetNode) => {
    setAskMerkPresetNode(presetNode);
    setAskMerkOpen(true);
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
    onOpenAskMerk: useCallback(() => handleOpenAskMerk(undefined), [handleOpenAskMerk]),
  });

  // Architecture panel's "highlight this layer" (Part 8, task section 10)
  // and Ask Merk's "[Focus X]"/"[Show Path]" reference buttons (Part 9,
  // task section 10) both resolve to the same thing: highlight/frame a
  // set of real node ids in the Structure graph — one mechanism, two
  // callers.
  const handleHighlightLayer = useCallback((nodeIds: readonly string[]) => {
    setMode('structure');
    setLayerHighlight({ nodeIds, nonce: Date.now() });
  }, []);

  return (
    <div className="merk-workspace">
      <div className="merk-workspace-topbar">
        <ModeSwitcher mode={mode} onChange={handleModeChange} />
        <button
          type="button"
          className="ask-merk-open-button"
          onClick={() => handleOpenAskMerk(undefined)}
        >
          Ask Merk
        </button>
      </div>
      <div className="merk-workspace-body">
        <div className={paneClassName(mode === 'structure')}>
          <GraphView
            tree={tree}
            activeFileNodeId={activeFileNodeId}
            externalFocus={structureFocus}
            resetNonce={resetNonce}
            layerHighlight={layerHighlight}
            onAskMerk={handleOpenAskMerk}
          />
        </div>
        {dependenciesMounted && (
          <div className={paneClassName(mode === 'dependencies')}>
            <DependencyGraphView
              activeFileNodeId={activeFileNodeId}
              externalFocus={dependencyFocus}
              resetNonce={resetNonce}
              onAskMerk={handleOpenAskMerk}
            />
          </div>
        )}
        {architectureMounted && (
          <div className={paneClassName(mode === 'architecture')}>
            <ArchitectureView onHighlightLayer={handleHighlightLayer} />
          </div>
        )}
        {askMerkOpen && (
          <AskMerkPanel
            open={askMerkOpen}
            onClose={() => setAskMerkOpen(false)}
            presetNode={askMerkPresetNode}
            onOpenReference={handleHighlightLayer}
          />
        )}
      </div>
    </div>
  );
}

function paneClassName(visible: boolean): string {
  return visible ? 'merk-mode-pane' : 'merk-mode-pane merk-mode-pane--hidden';
}
