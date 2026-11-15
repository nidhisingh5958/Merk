import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Integration harness for GraphViewPanel's orchestration logic — most
 * notably processChangeBatch, which sequences a tree update, a dependency-
 * graph update, and (conditionally) architecture/health recomputation for
 * one debounced batch of watcher events. That method has no unit tests of
 * its own anywhere else: it's the one place all of those already-tested
 * pure modules (treeUpdater, IncrementalAnalyzer, ArchitectureAnalyzer,
 * analyzeHealth) get wired together, which is exactly where a wiring bug
 * (wrong gating, wrong ordering, a signal that should propagate but
 * doesn't) would hide.
 *
 * GraphViewPanel imports `vscode` directly, and so does everything it
 * constructs (scanner/dependencies/watcher's vscode adapters) — there is no
 * real `vscode` module outside the extension host, so this mocks just
 * enough of it (an in-memory filesystem, controllable workspace folders,
 * fake FileSystemWatcher/WebviewPanel objects) to drive the real
 * GraphViewPanel/WorkspaceScanner/IncrementalAnalyzer/WorkspaceWatcher code
 * end to end, the same way the real extension host would. Nothing about
 * GraphViewPanel itself or the modules it calls is mocked — only the
 * `vscode` boundary is.
 *
 * Everything the mock factory needs must be declared *inside* it: vi.mock
 * is hoisted above the rest of this file, so top-level helper
 * classes/consts referenced from the factory would otherwise be accessed
 * before they're initialized.
 */

interface FakeWatcherHandle {
  created: ((uri: { toString(): string }) => void)[];
  changed: ((uri: { toString(): string }) => void)[];
  deleted: ((uri: { toString(): string }) => void)[];
}

interface WorkspaceFolderLike {
  uri: { toString(): string };
  name: string;
  index: number;
}

interface FakeWebviewPanel {
  webview: {
    html: string;
    cspSource: string;
    asWebviewUri: (uri: unknown) => unknown;
    postMessage: (message: unknown) => Promise<boolean>;
    onDidReceiveMessage: (listener: (message: unknown) => void) => { dispose: () => void };
  };
  reveal: () => void;
  onDidDispose: (listener: () => void) => { dispose: () => void };
  dispose: () => void;
  __test: {
    messageListeners: Set<(message: unknown) => void>;
    postedMessages: unknown[];
  };
}

interface FakeFsApi {
  writeFile: (uri: string, content: string) => void;
  deleteFile: (uri: string) => void;
  mkdir: (uri: string) => void;
  reset: () => void;
}

interface VscodeTestApi {
  fs: FakeFsApi;
  watchersByRoot: Map<string, FakeWatcherHandle>;
  setWorkspaceFolders: (folders: WorkspaceFolderLike[]) => void;
  getLastCreatedPanel: () => FakeWebviewPanel | undefined;
  reset: () => void;
}

vi.mock('vscode', () => {
  const FileType = { Unknown: 0, File: 1, Directory: 2, SymbolicLink: 64 } as const;

  class FakeUri {
    constructor(readonly value: string) {}
    toString(): string {
      return this.value;
    }
  }

  function joinPath(uri: FakeUri, ...segments: string[]): FakeUri {
    let value = uri.toString().replace(/\/+$/, '');
    for (const segment of segments) {
      value += `/${segment.replace(/^\/+/, '')}`;
    }
    return new FakeUri(value);
  }

  /** An in-memory stand-in for `vscode.workspace.fs`, keyed by full URI
   * string. Directories are never stored explicitly except via `mkdir`
   * (for an empty one) — everything else is derived from file paths, the
   * same way a real filesystem's directory structure is implied by what's
   * in it. */
  class FakeFs implements FakeFsApi {
    private readonly files = new Map<string, string>();
    private readonly explicitDirs = new Set<string>();

    reset(): void {
      this.files.clear();
      this.explicitDirs.clear();
    }
    writeFile(uri: string, content: string): void {
      this.files.set(uri, content);
    }
    deleteFile(uri: string): void {
      this.files.delete(uri);
    }
    mkdir(uri: string): void {
      this.explicitDirs.add(uri);
    }

    private isDirectory(uri: string): boolean {
      if (this.explicitDirs.has(uri)) return true;
      const prefix = `${uri}/`;
      for (const path of this.files.keys()) {
        if (path.startsWith(prefix)) return true;
      }
      for (const dir of this.explicitDirs) {
        if (dir.startsWith(prefix)) return true;
      }
      return false;
    }

    async readDirectory(dirUri: string): Promise<[string, number][]> {
      const prefix = `${dirUri}/`;
      const entries = new Map<string, number>();
      for (const path of this.files.keys()) {
        if (!path.startsWith(prefix)) continue;
        const rest = path.slice(prefix.length);
        const slash = rest.indexOf('/');
        if (slash === -1) {
          entries.set(rest, FileType.File);
        } else if (!entries.has(rest.slice(0, slash))) {
          entries.set(rest.slice(0, slash), FileType.Directory);
        }
      }
      for (const dir of this.explicitDirs) {
        if (!dir.startsWith(prefix)) continue;
        const rest = dir.slice(prefix.length);
        const slash = rest.indexOf('/');
        const name = slash === -1 ? rest : rest.slice(0, slash);
        if (!entries.has(name)) entries.set(name, FileType.Directory);
      }
      return [...entries.entries()];
    }

    async stat(uri: string): Promise<{ type: number; size: number }> {
      const content = this.files.get(uri);
      if (content !== undefined) {
        return { type: FileType.File, size: content.length };
      }
      if (this.isDirectory(uri)) {
        return { type: FileType.Directory, size: 0 };
      }
      throw new Error(`ENOENT: ${uri}`);
    }

    async readFile(uri: string): Promise<Uint8Array> {
      const content = this.files.get(uri);
      if (content === undefined) throw new Error(`ENOENT: ${uri}`);
      return new TextEncoder().encode(content);
    }
  }

  const fs = new FakeFs();
  const watchersByRoot = new Map<string, FakeWatcherHandle>();
  let workspaceFolders: WorkspaceFolderLike[] = [];
  let lastCreatedPanel: FakeWebviewPanel | undefined;
  const activeEditorListeners = new Set<(editor: unknown) => void>();

  class Disposable {
    constructor(private readonly callback: () => void) {}
    dispose(): void {
      this.callback();
    }
  }

  class RelativePattern {
    constructor(
      public readonly base: FakeUri,
      public readonly pattern: string,
    ) {}
  }

  function createFakeWebviewPanel(): FakeWebviewPanel {
    const messageListeners = new Set<(message: unknown) => void>();
    const disposeListeners = new Set<() => void>();
    const postedMessages: unknown[] = [];
    let disposed = false;
    return {
      webview: {
        html: '',
        cspSource: 'vscode-resource:',
        asWebviewUri: (uri: unknown) => uri,
        postMessage: async (message: unknown) => {
          postedMessages.push(message);
          return true;
        },
        onDidReceiveMessage: (listener: (message: unknown) => void) => {
          messageListeners.add(listener);
          return new Disposable(() => messageListeners.delete(listener));
        },
      },
      reveal: () => undefined,
      onDidDispose: (listener: () => void) => {
        disposeListeners.add(listener);
        return new Disposable(() => disposeListeners.delete(listener));
      },
      // Guarded: GraphViewPanel's own dispose() calls panel.dispose(), and
      // its onDidDispose listener (registered in the constructor) calls
      // back into GraphViewPanel.dispose() — real vscode.WebviewPanel.dispose()
      // is idempotent, so this mock has to be too, or that round-trip
      // recurses forever.
      dispose: () => {
        if (disposed) return;
        disposed = true;
        for (const listener of disposeListeners) listener();
      },
      __test: { messageListeners, postedMessages },
    };
  }

  function findWorkspaceFolder(value: string): WorkspaceFolderLike | undefined {
    return workspaceFolders.find(
      (f) => value === f.uri.toString() || value.startsWith(`${f.uri.toString()}/`),
    );
  }

  const testApi: VscodeTestApi = {
    fs,
    watchersByRoot,
    setWorkspaceFolders: (folders: WorkspaceFolderLike[]) => {
      workspaceFolders = folders;
    },
    getLastCreatedPanel: () => lastCreatedPanel,
    reset: () => {
      fs.reset();
      watchersByRoot.clear();
      workspaceFolders = [];
      lastCreatedPanel = undefined;
      activeEditorListeners.clear();
    },
  };

  return {
    FileType,
    ViewColumn: { One: 1 },
    Uri: {
      parse: (value: string) => new FakeUri(value),
      joinPath,
    },
    RelativePattern,
    Disposable,
    window: {
      get activeTextEditor() {
        return undefined;
      },
      createWebviewPanel: () => {
        lastCreatedPanel = createFakeWebviewPanel();
        return lastCreatedPanel;
      },
      createOutputChannel: () => ({ appendLine: () => undefined, dispose: () => undefined }),
      onDidChangeActiveTextEditor: (listener: (editor: unknown) => void) => {
        activeEditorListeners.add(listener);
        return new Disposable(() => activeEditorListeners.delete(listener));
      },
      showInformationMessage: async () => undefined,
      showTextDocument: async () => undefined,
    },
    workspace: {
      get workspaceFolders() {
        return workspaceFolders.length > 0 ? workspaceFolders : undefined;
      },
      onDidChangeWorkspaceFolders: () => new Disposable(() => undefined),
      getWorkspaceFolder: (uri: FakeUri) => findWorkspaceFolder(uri.toString()),
      asRelativePath: (uri: FakeUri) => {
        const folder = findWorkspaceFolder(uri.toString());
        return folder ? uri.toString().slice(folder.uri.toString().length + 1) : uri.toString();
      },
      openTextDocument: async () => ({}),
      createFileSystemWatcher: (pattern: RelativePattern) => {
        const rootUri = pattern.base.toString();
        const handle: FakeWatcherHandle = { created: [], changed: [], deleted: [] };
        watchersByRoot.set(rootUri, handle);
        return {
          onDidCreate: (cb: (uri: { toString(): string }) => void) => {
            handle.created.push(cb);
            return new Disposable(() => undefined);
          },
          onDidChange: (cb: (uri: { toString(): string }) => void) => {
            handle.changed.push(cb);
            return new Disposable(() => undefined);
          },
          onDidDelete: (cb: (uri: { toString(): string }) => void) => {
            handle.deleted.push(cb);
            return new Disposable(() => undefined);
          },
          dispose: () => {
            watchersByRoot.delete(rootUri);
          },
        };
      },
      fs: {
        readDirectory: (uri: FakeUri) => fs.readDirectory(uri.toString()),
        stat: (uri: FakeUri) => fs.stat(uri.toString()),
        readFile: (uri: FakeUri) => fs.readFile(uri.toString()),
      },
    },
    commands: {
      executeCommand: async () => undefined,
    },
    __test: testApi,
  };
});

import * as vscode from 'vscode';
import { GraphViewPanel } from './GraphViewPanel';
import type { HostToWebviewMessage, WebviewToHostMessage } from '../shared/messages';

const testApi = (vscode as unknown as { __test: VscodeTestApi }).__test;
const WORKSPACE_URI = 'file:///workspace';

function send(panel: FakeWebviewPanel, message: WebviewToHostMessage): void {
  for (const listener of panel.__test.messageListeners) {
    listener(message);
  }
}

function postedOfType<T extends HostToWebviewMessage['type']>(
  panel: FakeWebviewPanel,
  type: T,
): Extract<HostToWebviewMessage, { type: T }>[] {
  return panel.__test.postedMessages.filter(
    (m): m is Extract<HostToWebviewMessage, { type: T }> =>
      typeof m === 'object' && m !== null && (m as { type?: unknown }).type === type,
  );
}

function createFakeContext(): vscode.ExtensionContext {
  return {
    extensionUri: vscode.Uri.parse('file:///ext'),
    secrets: {
      get: async () => undefined,
      store: async () => undefined,
      delete: async () => undefined,
    },
  } as unknown as vscode.ExtensionContext;
}

function setUpWorkspace(files: Record<string, string>): FakeWebviewPanel {
  testApi.setWorkspaceFolders([
    { uri: vscode.Uri.parse(WORKSPACE_URI), name: 'workspace', index: 0 },
  ]);
  for (const [relativePath, content] of Object.entries(files)) {
    testApi.fs.writeFile(`${WORKSPACE_URI}/${relativePath}`, content);
  }
  GraphViewPanel.createOrShow(createFakeContext());
  return testApi.getLastCreatedPanel()!;
}

beforeEach(() => {
  testApi.reset();
});

afterEach(() => {
  GraphViewPanel.currentPanel?.dispose();
});

describe('GraphViewPanel — initial scan and dependency graph', () => {
  it('scans the real (faked) filesystem and reports the dependency graph it implies', async () => {
    const panel = setUpWorkspace({
      'src/a.ts': `import './b';`,
      'src/b.ts': ``,
    });

    send(panel, { type: 'webview:ready' });
    await vi.waitFor(() => expect(postedOfType(panel, 'host:projectTree')).toHaveLength(1));

    const tree = postedOfType(panel, 'host:projectTree')[0].tree;
    const srcDir = tree.roots[0].children?.find((n) => n.name === 'src');
    expect(srcDir?.children?.map((n) => n.name).sort()).toEqual(['a.ts', 'b.ts']);

    send(panel, { type: 'webview:requestDependencyGraph' });
    await vi.waitFor(() => expect(postedOfType(panel, 'host:dependencyGraph')).toHaveLength(1));

    const graph = postedOfType(panel, 'host:dependencyGraph')[0].graph;
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].source.endsWith('src/a.ts')).toBe(true);
    expect(graph.edges[0].target.endsWith('src/b.ts')).toBe(true);
  });
});

describe('GraphViewPanel — processChangeBatch', () => {
  it('propagates a watcher-reported file change into both the project tree and the dependency graph', async () => {
    const panel = setUpWorkspace({
      'src/a.ts': `import './b';`,
      'src/b.ts': ``,
    });

    send(panel, { type: 'webview:ready' });
    await vi.waitFor(() => expect(postedOfType(panel, 'host:projectTree')).toHaveLength(1));
    send(panel, { type: 'webview:requestDependencyGraph' });
    await vi.waitFor(() => expect(postedOfType(panel, 'host:dependencyGraph')).toHaveLength(1));

    // A new file (c.ts) appears, and a.ts is edited to import it — exactly
    // what WorkspaceWatcher would report as one 'created' + one 'changed'
    // raw event once its debounce window flushes.
    testApi.fs.writeFile(`${WORKSPACE_URI}/src/c.ts`, ``);
    testApi.fs.writeFile(`${WORKSPACE_URI}/src/a.ts`, `import './b';\nimport './c';`);
    const handle = testApi.watchersByRoot.get(WORKSPACE_URI)!;
    for (const cb of handle.created) cb(vscode.Uri.parse(`${WORKSPACE_URI}/src/c.ts`));
    for (const cb of handle.changed) cb(vscode.Uri.parse(`${WORKSPACE_URI}/src/a.ts`));

    await vi.waitFor(() => expect(postedOfType(panel, 'host:projectTreeUpdated')).toHaveLength(1), {
      timeout: 2000,
    });
    await vi.waitFor(
      () => expect(postedOfType(panel, 'host:dependencyGraphUpdated')).toHaveLength(1),
      { timeout: 2000 },
    );

    const updatedTree = postedOfType(panel, 'host:projectTreeUpdated')[0].tree;
    const srcDir = updatedTree.roots[0].children?.find((n) => n.name === 'src');
    expect(srcDir?.children?.map((n) => n.name).sort()).toEqual(['a.ts', 'b.ts', 'c.ts']);

    const updatedGraph = postedOfType(panel, 'host:dependencyGraphUpdated')[0].graph;
    expect(updatedGraph.edges).toHaveLength(2);
    expect(updatedGraph.nodes.map((n) => n.path).sort()).toEqual([
      'src/a.ts',
      'src/b.ts',
      'src/c.ts',
    ]);
  });

  it('recomputes architecture analysis on a relevant change, but never computes health analysis the user never requested', async () => {
    const panel = setUpWorkspace({
      'presentation/Login.ts': ``,
      'domain/Auth.ts': ``,
      'data/AuthRepository.ts': ``,
    });

    send(panel, { type: 'webview:ready' });
    await vi.waitFor(() => expect(postedOfType(panel, 'host:projectTree')).toHaveLength(1));
    send(panel, { type: 'webview:requestArchitectureAnalysis' });
    await vi.waitFor(() => expect(postedOfType(panel, 'host:architectureAnalysis')).toHaveLength(1));

    testApi.fs.writeFile(`${WORKSPACE_URI}/presentation/Signup.ts`, ``);
    const handle = testApi.watchersByRoot.get(WORKSPACE_URI)!;
    for (const cb of handle.created) cb(vscode.Uri.parse(`${WORKSPACE_URI}/presentation/Signup.ts`));

    // The tree change alone (a new file under a layer directory) is enough
    // to make processChangeBatch recompute the already-active architecture
    // analysis — a second host:architectureAnalysis message, reflecting the
    // new file.
    await vi.waitFor(
      () => expect(postedOfType(panel, 'host:architectureAnalysis')).toHaveLength(2),
      { timeout: 2000 },
    );

    // Health analysis was never requested in this test, so
    // this.lastHealthAnalyses was never set — processChangeBatch's own
    // gating must mean this file change never triggers it uninvited.
    expect(postedOfType(panel, 'host:healthAnalysis')).toHaveLength(0);
  });
});
