import path from 'path';

/**
 * Security: Path Traversal Prevention
 * True when targetPath is baseDir itself or inside it. A bare prefix check would also accept a
 * sibling such as `ui-backup/` next to `ui/`.
 */
export function isSafePath(baseDir: string, targetPath: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  return resolvedTarget === resolvedBase || resolvedTarget.startsWith(resolvedBase + path.sep);
}
