import type { AppState } from '../types';
import { parseAppStateJson } from './validation';

export const STORAGE_KEY = 'revisit:v1';

const IMPORT_PREFIX = "That file doesn't look like a Revisit backup.";

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Read and validate the saved state. Returns null when storage is missing,
 * unreadable, empty, corrupt, or no longer matches the schema. Never throws.
 */
export function loadState(): AppState | null {
  try {
    const storage = getStorage();
    if (!storage) return null;
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null || raw.trim().length === 0) return null;
    const result = parseAppStateJson(raw);
    return result.ok ? result.state : null;
  } catch {
    return null;
  }
}

/** Persist state. Storage failures (quota, privacy mode) are swallowed. */
export function saveState(state: AppState): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Keep the app usable for this session even if persistence is unavailable.
  }
}

/** Remove the saved state. Never throws. */
export function clearState(): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage access errors.
  }
}

/** Pretty-print state for export as a backup file. */
export function serializeState(state: AppState): string {
  return JSON.stringify(state, null, 2);
}

/**
 * Validate an imported backup file. Throws a friendly Error naming the first
 * specific validation issue instead of returning partial data.
 */
export function parseImportedState(raw: string): AppState {
  const result = parseAppStateJson(raw);
  if (result.ok) return result.state;
  const firstIssue = result.errors[0] ?? 'The file has an unexpected shape.';
  throw new Error(`${IMPORT_PREFIX} ${firstIssue}`);
}
