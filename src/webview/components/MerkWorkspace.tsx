import { useState } from 'react';
import type { ScanResult } from '../../scanner/types';
import { DependencyGraphView } from './dependencies/DependencyGraphView';
import { GraphView } from './GraphView';
import { ModeSwitcher, type ViewMode } from './ModeSwitcher';

interface MerkWorkspaceProps {
  tree: ScanResult;
}

/**
 * Owns the Structure/Dependencies mode switch. GraphView (Part 4) is
 * rendered completely unmodified and always mounted — switching modes
 * never touches its internals, so structure-mode behavior is unaffected
 * by this phase (toggling visibility via CSS, not unmounting it).
 *
 * DependencyGraphView is mounted lazily: only once the user switches to
 * Dependency mode for the first time, which is also the moment
 * useDependencyGraph actually requests analysis (see that hook). After
 * that first mount it's kept alive (hidden via CSS on subsequent switches
 * back to Structure) so re-visiting Dependencies doesn't re-request
 * analysis for a tree that hasn't changed.
 */
export function MerkWorkspace({ tree }: MerkWorkspaceProps): JSX.Element {
  const [mode, setMode] = useState<ViewMode>('structure');
  const [dependenciesMounted, setDependenciesMounted] = useState(false);

  const handleModeChange = (next: ViewMode): void => {
    setMode(next);
    if (next === 'dependencies') {
      setDependenciesMounted(true);
    }
  };

  return (
    <div className="merk-workspace">
      <ModeSwitcher mode={mode} onChange={handleModeChange} />
      <div className="merk-workspace-body">
        <div className={paneClassName(mode === 'structure')}>
          <GraphView tree={tree} />
        </div>
        {dependenciesMounted && (
          <div className={paneClassName(mode === 'dependencies')}>
            <DependencyGraphView />
          </div>
        )}
      </div>
    </div>
  );
}

function paneClassName(visible: boolean): string {
  return visible ? 'merk-mode-pane' : 'merk-mode-pane merk-mode-pane--hidden';
}
