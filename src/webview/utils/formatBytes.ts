const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/** Formats a byte count for display, e.g. 42 -> "42 B", 15360 -> "15 KB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < UNITS.length - 1) {
    value /= 1024;
    unitIndex++;
  }

  const precision = value >= 10 ? 0 : 1;
  return `${value.toFixed(precision)} ${UNITS[unitIndex]}`;
}
