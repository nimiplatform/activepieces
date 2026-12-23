export interface ActivepiecesSessionLifecycleOptions {
  readonly onClearCredentials?: () => Promise<void> | void;
  readonly onRelockSafety?: () => void;
  readonly resetRenderer: () => void;
}

export interface ActivepiecesSessionLifecycleController {
  readonly onSessionInvalidated: () => void;
}

export function createActivepiecesSessionLifecycleHandlers(
  options: ActivepiecesSessionLifecycleOptions,
): ActivepiecesSessionLifecycleController {
  return {
    onSessionInvalidated(): void {
      options.onRelockSafety?.();
      void Promise.resolve(options.onClearCredentials?.()).finally(() => {
        options.resetRenderer();
      });
    },
  };
}
