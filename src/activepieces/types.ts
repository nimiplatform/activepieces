export interface ActivepiecesConnectionInfo {
  readonly serverUrl: string;
  readonly serverOrigin: string;
  readonly proxyBaseUrl: string;
  readonly projectId?: string;
  readonly label: string;
  readonly hasApiKey: true;
  readonly updatedAt: string;
  readonly sessionOnly: boolean;
}

export interface ActivepiecesReconnectHint {
  readonly serverUrl: string;
  readonly label: string;
  readonly projectId?: string;
  readonly reason:
    | 'legacy-plaintext-purged'
    | 'encryption-unavailable'
    | 'session-only-reconnect';
}

export interface ActivepiecesSafetyState {
  readonly mutationsUnlocked: boolean;
}

export interface ActivepiecesConnectionTestResult {
  readonly ok: boolean;
  readonly statusCode: number;
  readonly serverUrl?: string;
  readonly serverOrigin?: string;
  readonly projectCount?: number;
  readonly detectedProjectId?: string | null;
  readonly flowCount?: number;
  readonly error?: string;
}

export interface ActivepiecesHostBridge {
  readonly getConnection: () => Promise<ActivepiecesConnectionInfo | null>;
  readonly getReconnectHint: () => Promise<ActivepiecesReconnectHint | null>;
  readonly getSafetyState: () => Promise<ActivepiecesSafetyState>;
  readonly setMutationsUnlocked: (unlocked: boolean) => Promise<ActivepiecesSafetyState>;
  readonly testConnection: (input: {
    readonly serverUrl: string;
    readonly apiKey: string;
    readonly projectId?: string;
  }) => Promise<ActivepiecesConnectionTestResult>;
  readonly saveConnection: (input: {
    readonly serverUrl: string;
    readonly apiKey: string;
    readonly projectId?: string;
    readonly label?: string;
  }) => Promise<ActivepiecesConnectionInfo>;
  readonly disconnect: () => Promise<{ readonly ok: boolean }>;
}

export interface ActivepiecesProject {
  readonly id: string;
  readonly displayName: string;
  readonly created?: string;
}

export interface ActivepiecesFlowStep {
  readonly name: string;
  readonly displayName: string;
  readonly type: string;
  readonly valid?: boolean;
  readonly settings?: Record<string, unknown>;
  readonly nextAction?: ActivepiecesFlowStep | null;
}

export interface ActivepiecesFlowVersion {
  readonly id: string;
  readonly displayName: string;
  readonly state?: string;
  readonly valid?: boolean;
  readonly trigger?: ActivepiecesFlowStep | null;
}

export interface ActivepiecesFlow {
  readonly id: string;
  readonly projectId: string;
  readonly status: 'ENABLED' | 'DISABLED' | string;
  readonly publishedVersionId?: string | null;
  readonly created?: string;
  readonly updated?: string;
  readonly version: ActivepiecesFlowVersion;
}

export interface ActivepiecesFlowRun {
  readonly id: string;
  readonly projectId: string;
  readonly flowId: string;
  readonly flowVersionId?: string;
  readonly flowDisplayName?: string;
  readonly status: string;
  readonly startTime?: string;
  readonly finishTime?: string;
  readonly duration?: number;
  readonly failedStepName?: string | null;
  readonly steps?: Record<string, unknown>;
  readonly error?: unknown;
}

export interface ActivepiecesAppConnection {
  readonly id: string;
  readonly externalId?: string;
  readonly displayName: string;
  readonly pieceName: string;
  readonly status: string;
  readonly type?: string;
  readonly updated?: string;
}

export interface ActivepiecesLiveSnapshot {
  readonly projects: readonly ActivepiecesProject[];
  readonly activeProjectId: string | null;
  readonly flows: readonly ActivepiecesFlow[];
  readonly flowRuns: readonly ActivepiecesFlowRun[];
  readonly appConnections: readonly ActivepiecesAppConnection[];
  readonly syncedAtIso: string;
}
