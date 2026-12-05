const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getPathForFile: (file) => {
    if (!file) return '';
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function') {
        return webUtils.getPathForFile(file);
      }
    } catch (_) { }
    return file.path || '';
  },
  getStatus: () => ipcRenderer.invoke('get-status'),
  getLogs: () => ipcRenderer.invoke('get-logs'),
  startServer: () => ipcRenderer.invoke('start-server'),
  cancelStartServer: () => ipcRenderer.invoke('cancel-start-server'),
  stopServer: () => ipcRenderer.invoke('stop-server'),
  startTunnel: (params) => ipcRenderer.invoke('start-tunnel', params),
  stopTunnel: () => ipcRenderer.invoke('stop-tunnel'),
  openVttApp: (url) => ipcRenderer.invoke('open-vtt-app', url),
  openVttBrowser: (url) => ipcRenderer.invoke('open-vtt-browser', url),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openPresentationWindow: (params) => ipcRenderer.invoke('open-presentation-window', params),
  closePresentationWindow: () => ipcRenderer.invoke('close-presentation-window'),
  updateServerPort: (params) => ipcRenderer.invoke('config-update-port', params),
  openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
  openBackupsFolder: () => ipcRenderer.invoke('open-backups-folder'),
  selectDataFolder: () => ipcRenderer.invoke('select-data-folder'),
  selectBackupsFolder: () => ipcRenderer.invoke('select-backups-folder'),
  backupCampaign: () => ipcRenderer.invoke('backup-campaign'),
  restoreBackup: (filePath) => ipcRenderer.invoke('restore-backup', filePath),

  // GM Credentials & Campaign Management
  getGmCredentials: () => ipcRenderer.invoke('get-gm-credentials'),
  setGmCredentials: (creds) => ipcRenderer.invoke('set-gm-credentials', creds),
  gmGetCampaigns: () => ipcRenderer.invoke('gm-get-campaigns'),
  gmGetCampaignDetails: (id) => ipcRenderer.invoke('gm-get-campaign-details', id),
  gmSaveCampaign: (campaign) => ipcRenderer.invoke('gm-save-campaign', campaign),
  gmCreateCampaign: (data) => ipcRenderer.invoke('gm-create-campaign', data),
  gmDeleteCampaign: (id) => ipcRenderer.invoke('gm-delete-campaign', id),
  gmDuplicateCampaign: (id) => ipcRenderer.invoke('gm-duplicate-campaign', id),
  gmLocalizeDiscordMedia: (id) => ipcRenderer.invoke('gm-localize-discord-media', id),
  gmExportCampaign: (id) => ipcRenderer.invoke('gm-export-campaign', id),
  gmImportCampaign: (filePath) => ipcRenderer.invoke('gm-import-campaign', filePath),
  gmExportGranular: (params) => ipcRenderer.invoke('gm-export-granular', params),
  gmImportGranular: (params) => ipcRenderer.invoke('gm-import-granular', params),
  gmDeleteEntity: (params) => ipcRenderer.invoke('gm-delete-entity', params),

  // Database Sources & Homebrew Management
  sourcesGetAll: (campaignId) => ipcRenderer.invoke('sources-get-all', campaignId),
  sourcesToggle: (params) => ipcRenderer.invoke('sources-toggle', params),
  sourcesBatchToggle: (params) => ipcRenderer.invoke('sources-batch-toggle', params),
  sourcesTogglePartnered: (params) => ipcRenderer.invoke('sources-toggle-partnered', params),
  sourcesToggleUA: (params) => ipcRenderer.invoke('sources-toggle-ua', params),
  sourcesSaveUiState: (params) => ipcRenderer.invoke('sources-save-ui-state', params),
  sourcesApplyPreset: (params) => ipcRenderer.invoke('sources-apply-preset', params),
  sourcesGetDetails: (params) => ipcRenderer.invoke('sources-get-details', params),
  sourcesSaveDetails: (data) => ipcRenderer.invoke('sources-save-details', data),
  sourcesAddFile: (params) => ipcRenderer.invoke('sources-add-file', params),
  sourcesCreateCustom: (data) => ipcRenderer.invoke('sources-create-custom', data),
  sourcesDeleteCustom: (params) => ipcRenderer.invoke('sources-delete-custom', params),
  sourcesRevealFile: (filePath) => ipcRenderer.invoke('sources-reveal-file', filePath),
  sourcesSearchCompendium: (params) => ipcRenderer.invoke('sources-search-compendium', params),
  sourcesGetEntityFull: (params) => ipcRenderer.invoke('sources-get-entity-full', params),
  sourcesGetEntityFullData: (params) => ipcRenderer.invoke('sources-get-entity-full', params),
  sourcesExport: (params) => ipcRenderer.invoke('sources-export', params),
  sourcesSelectAsset: () => ipcRenderer.invoke('sources-select-asset'),
  sourcesSearchGlobal: (params) => ipcRenderer.invoke('sources-search-global', params),
  sourcesGetPreview: (params) => ipcRenderer.invoke('sources-get-preview', params),
  sourcesSelectImportFiles: () => ipcRenderer.invoke('sources-select-import-files'),
  sourcesSelectImportFolder: () => ipcRenderer.invoke('sources-select-import-folder'),
  sourcesInspectBulk: (params) => ipcRenderer.invoke('sources-inspect-bulk', params),
  sourcesExecuteBulkImport: (params) => ipcRenderer.invoke('sources-execute-bulk-import', params),
  sourcesResetCampaign: (campaignId) => ipcRenderer.invoke('sources-reset-campaign', campaignId),
  sourcesImportFromUrl: (params) => ipcRenderer.invoke('sources-import-from-url', params),
  sourcesUploadAdventureImages: (params) => ipcRenderer.invoke('sources-upload-adventure-images', params),
  sourcesSyncToServer: () => ipcRenderer.invoke('sources-sync-to-server'),

  // Direct STUN P2P Room Management
  p2pGetStatus: () => ipcRenderer.invoke('p2p-get-status'),
  p2pStartRoom: (params) => ipcRenderer.invoke('p2p-start-room', params),
  p2pStopRoom: () => ipcRenderer.invoke('p2p-stop-room'),
  p2pRegenCode: () => ipcRenderer.invoke('p2p-regen-code'),

  onStatusUpdate: (callback) => {
    const subscription = (_, data) => callback(data);
    ipcRenderer.on('status-update', subscription);
    return () => ipcRenderer.removeListener('status-update', subscription);
  },

  onLogUpdate: (callback) => {
    const subscription = (_, log) => callback(log);
    ipcRenderer.on('log-update', subscription);
    return () => ipcRenderer.removeListener('log-update', subscription);
  },

  onPresentationStatusUpdate: (callback) => {
    const subscription = (_, data) => callback(data);
    ipcRenderer.on('presentation-status-update', subscription);
    return () => ipcRenderer.removeListener('presentation-status-update', subscription);
  }
});
