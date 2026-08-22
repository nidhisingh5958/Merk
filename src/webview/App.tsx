import { GraphView } from './components/GraphView';
import { StatusMessage } from './components/StatusMessage';
import { useProjectScan } from './hooks/useProjectScan';

/**
 * Root component. Deliberately just a state-machine switch — all the real
 * work (graph transform, layout, interaction) lives in GraphView and below,
 * so this stays easy to scan regardless of how much the graph view grows.
 */
export function App(): JSX.Element {
  const scanState = useProjectScan();

  switch (scanState.status) {
    case 'loading':
      return <StatusMessage message="Analyzing project…" />;
    case 'empty':
      return <StatusMessage message="No workspace is currently open." />;
    case 'ready':
      return <GraphView tree={scanState.tree} />;
  }
}
