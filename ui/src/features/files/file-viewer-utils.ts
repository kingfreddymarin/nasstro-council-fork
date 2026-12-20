/**
 * Resolves the initial Files root from the priority chain:
 *   urlPath (from ?path= URL param) → harnessHome (from store) → null
 *
 * No localStorage — the floor root is the right default on every fresh open.
 */
export function resolveInitialRoot(
  urlPath: string | null | undefined,
  harnessHome: string | null,
): string | null {
  return urlPath ?? harnessHome;
}

/**
 * Splits an absolute path into its parent directory and basename.
 * Used when navigating to a file path: root = parent dir, name = file.
 */
export function splitFilePath(absPath: string): { root: string; name: string } {
  const sep = absPath.lastIndexOf('/');
  return sep >= 0
    ? { root: absPath.slice(0, sep) || '/', name: absPath.slice(sep + 1) }
    : { root: '/', name: absPath };
}
