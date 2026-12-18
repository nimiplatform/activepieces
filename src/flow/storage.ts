import { createInitialSeedFlows, createInitialSeedRuns } from './templates';
import type { AutomationFlow, FlowRunRecord } from './types';

export const FLOWS_STORAGE_KEY = 'activepieces.nimi.flows.v1';
export const RUNS_STORAGE_KEY = 'activepieces.nimi.runs.v1';
const MAX_STORED_RUNS = 100;

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadStoredFlows(): readonly AutomationFlow[] {
  const storage = getSafeStorage();
  if (!storage) return createInitialSeedFlows();
  try {
    const raw = storage.getItem(FLOWS_STORAGE_KEY);
    if (!raw) {
      const seed = createInitialSeedFlows();
      saveStoredFlows(seed);
      return seed;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seed = createInitialSeedFlows();
      saveStoredFlows(seed);
      return seed;
    }
    return parsed as AutomationFlow[];
  } catch {
    return createInitialSeedFlows();
  }
}

export function saveStoredFlows(flows: readonly AutomationFlow[]): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(FLOWS_STORAGE_KEY, JSON.stringify(flows));
  } catch {
    // Ignore storage quota issues in constrained environments.
  }
}

export function loadStoredRuns(
  seedFlows?: readonly AutomationFlow[],
): readonly FlowRunRecord[] {
  const storage = getSafeStorage();
  if (!storage) {
    return createInitialSeedRuns(seedFlows ?? createInitialSeedFlows());
  }
  try {
    const raw = storage.getItem(RUNS_STORAGE_KEY);
    if (!raw) {
      const seed = createInitialSeedRuns(seedFlows ?? loadStoredFlows());
      saveStoredRuns(seed);
      return seed;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed as FlowRunRecord[];
  } catch {
    return [];
  }
}

export function saveStoredRuns(runs: readonly FlowRunRecord[]): void {
  const storage = getSafeStorage();
  if (!storage) return;
  try {
    storage.setItem(RUNS_STORAGE_KEY, JSON.stringify(runs.slice(0, MAX_STORED_RUNS)));
  } catch {
    // Ignore storage quota issues in constrained environments.
  }
}
