import { Component, type ErrorInfo, type ReactNode } from 'react';
import { MerkWorkspace } from './components/MerkWorkspace';
import { StatusMessage } from './components/StatusMessage';
import { useProjectScan } from './hooks/useProjectScan';

/**
 * Root component. Deliberately just a state-machine switch — all the real
 * work (mode switching, graph transforms, layout, interaction) lives in
 * MerkWorkspace and below, so this stays easy to scan regardless of how
 * much the graph views grow.
 */
export function App(): JSX.Element {
  const scanState = useProjectScan();

  switch (scanState.status) {
    case 'loading':
      return <StatusMessage message="Analyzing project…" />;
    case 'empty':
      return <StatusMessage message="No workspace is currently open." />;
    case 'ready':
      return <MerkWorkspace tree={scanState.tree} />;
  }
}

interface ErrorBoundaryState {
  error: Error | undefined;
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { error: undefined };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Merk webview failed to render.', error, info.componentStack);
  }

  public render(): ReactNode {
    if (this.state.error) {
      return (
        <StatusMessage
          message={`Merk could not render this workspace: ${this.state.error.message}`}
        />
      );
    }
    return this.props.children;
  }
}
