import * as vscode from 'vscode';
import { GraphViewPanel } from './panels/GraphViewPanel';
import { clearOpenAiApiKey, setOpenAiApiKey } from './panels/aiProviderFactory';
import { logger } from './utils/logger';

/**
 * Entry point. Kept intentionally thin: this file only wires VS Code's
 * activation lifecycle to the rest of the extension. Actual behavior lives
 * in dedicated modules (panels/, utils/, and future graph/workspace-scanning
 * modules) so those pieces stay testable and reusable without importing the
 * `vscode` activation surface.
 */
export function activate(context: vscode.ExtensionContext): void {
  logger.info('Merk activated.');

  const openGraphView = vscode.commands.registerCommand('merk.openGraphView', () => {
    GraphViewPanel.createOrShow(context);
  });

  // Each "with the current file" command captures activeTextEditor
  // *before* opening/revealing Merk's panel — creating or focusing a
  // webview panel can itself shift which editor VS Code considers active,
  // so capturing after that point would sometimes resolve the wrong file.
  const focusCurrentFile = vscode.commands.registerCommand('merk.focusCurrentFile', () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showInformationMessage('Merk: no active file to focus.');
      return;
    }
    GraphViewPanel.createOrShow(context);
    GraphViewPanel.currentPanel?.focusFileByUri(editor.document.uri);
  });

  const showDependenciesOfCurrentFile = vscode.commands.registerCommand(
    'merk.showDependenciesOfCurrentFile',
    () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        void vscode.window.showInformationMessage('Merk: no active file to show dependencies of.');
        return;
      }
      GraphViewPanel.createOrShow(context);
      GraphViewPanel.currentPanel?.showDependencyNeighborhoodByUri(editor.document.uri, 'outgoing');
    },
  );

  const showDependentsOfCurrentFile = vscode.commands.registerCommand(
    'merk.showDependentsOfCurrentFile',
    () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        void vscode.window.showInformationMessage('Merk: no active file to show dependents of.');
        return;
      }
      GraphViewPanel.createOrShow(context);
      GraphViewPanel.currentPanel?.showDependencyNeighborhoodByUri(editor.document.uri, 'incoming');
    },
  );

  const resetGraphFilters = vscode.commands.registerCommand('merk.resetGraphFilters', () => {
    GraphViewPanel.createOrShow(context);
    GraphViewPanel.currentPanel?.resetFilters();
  });

  const askMerk = vscode.commands.registerCommand('merk.askMerk', () => {
    GraphViewPanel.createOrShow(context);
    GraphViewPanel.currentPanel?.openAskMerk();
  });

  // API key entry (task sections 15/16): SecretStorage only, never
  // package.json/settings.json/source — the standard VS Code pattern for
  // extension credentials, and the only place this key is ever written.
  const setOpenAiKey = vscode.commands.registerCommand('merk.setOpenAiApiKey', async () => {
    const apiKey = await vscode.window.showInputBox({
      title: 'Merk: Set OpenAI API Key',
      prompt: 'Enter your OpenAI API key. It is stored securely via VS Code SecretStorage.',
      password: true,
      ignoreFocusOut: true,
    });
    if (!apiKey) {
      return;
    }
    await setOpenAiApiKey(context.secrets, apiKey);
    void vscode.window.showInformationMessage('Merk: OpenAI API key saved.');
  });

  const clearOpenAiKey = vscode.commands.registerCommand('merk.clearOpenAiApiKey', async () => {
    await clearOpenAiApiKey(context.secrets);
    void vscode.window.showInformationMessage('Merk: OpenAI API key removed.');
  });

  context.subscriptions.push(
    openGraphView,
    focusCurrentFile,
    showDependenciesOfCurrentFile,
    showDependentsOfCurrentFile,
    resetGraphFilters,
    askMerk,
    setOpenAiKey,
    clearOpenAiKey,
  );
}

export function deactivate(): void {
  logger.dispose();
}
