import * as vscode from 'vscode';
import { GraphViewPanel } from './panels/GraphViewPanel';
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
    GraphViewPanel.createOrShow(context.extensionUri);
  });

  context.subscriptions.push(openGraphView);
}

export function deactivate(): void {
  logger.dispose();
}
