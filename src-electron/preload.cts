import { contextBridge, ipcRenderer } from 'electron';
import { installNimiElectronRuntimeBridge } from '@nimiplatform/kit/shell/electron/preload-cjs';

installNimiElectronRuntimeBridge({ contextBridge, ipcRenderer });

contextBridge.exposeInMainWorld('activepiecesNimiHost', {
  getConnection: () => ipcRenderer.invoke('activepieces:get-connection'),
  getReconnectHint: () => ipcRenderer.invoke('activepieces:get-reconnect-hint'),
  getSafetyState: () => ipcRenderer.invoke('activepieces:get-safety-state'),
  setMutationsUnlocked: (unlocked: boolean) =>
    ipcRenderer.invoke('activepieces:set-mutations-unlocked', { unlocked }),
  testConnection: (input: { serverUrl: string; apiKey: string; projectId?: string }) =>
    ipcRenderer.invoke('activepieces:test-connection', input),
  saveConnection: (input: {
    serverUrl: string;
    apiKey: string;
    projectId?: string;
    label?: string;
  }) => ipcRenderer.invoke('activepieces:save-connection', input),
  disconnect: () => ipcRenderer.invoke('activepieces:disconnect'),
});
