import * as vscode from 'vscode';

/**
 * Thin wrapper around a VS Code output channel ("Merk" in the Output panel).
 * Centralizing logging here now means future subsystems (workspace scanning,
 * graph building, etc.) get consistent, timestamped, filterable output
 * instead of ad-hoc console.log calls that are invisible in the packaged
 * extension.
 */
class Logger {
  private channel: vscode.OutputChannel | undefined;

  private getChannel(): vscode.OutputChannel {
    if (!this.channel) {
      this.channel = vscode.window.createOutputChannel('Merk');
    }
    return this.channel;
  }

  private write(level: string, message: string): void {
    const timestamp = new Date().toISOString();
    this.getChannel().appendLine(`[${timestamp}] [${level}] ${message}`);
  }

  info(message: string): void {
    this.write('INFO', message);
  }

  warn(message: string): void {
    this.write('WARN', message);
  }

  error(message: string, error?: unknown): void {
    this.write('ERROR', message);
    if (error instanceof Error) {
      this.write('ERROR', error.stack ?? error.message);
    } else if (error !== undefined) {
      this.write('ERROR', String(error));
    }
  }

  dispose(): void {
    this.channel?.dispose();
  }
}

/** Singleton logger for the extension's lifetime. */
export const logger = new Logger();
