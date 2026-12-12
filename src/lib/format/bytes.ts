const UNITS = ["B", "KiB", "MiB", "GiB", "TiB"] as const;

/**
 * Formats byte values into human-readable binary units.
 * Returns `unknownLabel` for null/undefined so unknown hardware values are never rendered as 0.
 */
export function formatBytes(
  bytes: number | null | undefined,
  unknownLabel: string,
): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) {
    return unknownLabel;
  }
  if (bytes < 0) {
    return unknownLabel;
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const formatted = value >= 100 ? value.toFixed(0) : value.toFixed(1);
  return `${formatted} ${UNITS[unitIndex]}`;
}
