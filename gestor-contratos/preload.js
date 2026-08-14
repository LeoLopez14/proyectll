const { contextBridge, ipcRenderer } = require('electron');

// Expone de forma segura las APIs de Electron al renderer (index.html)
contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,

  /** Abre el diálogo nativo de Windows para elegir carpeta base */
  selectDirectory: () => ipcRenderer.invoke('select-directory'),

  /** Guarda el archivo .docx en la subcarpeta correspondiente
   *  @param {ArrayBuffer} arrayBuffer  Contenido del archivo
   *  @param {string}      filename     Nombre del archivo (ej: Contrato_Juan_Fiduciario.docx)
   *  @param {string}      subfolder    Nombre de la subcarpeta (ej: Contratos Fiduciario)
   *  @returns {{ success, path, directory, subfolder, error }}
   */
  saveFile: (arrayBuffer, filename, subfolder) =>
    ipcRenderer.invoke('save-file', { arrayBuffer, filename, subfolder }),

  /** Abre en el Explorador de Windows la carpeta donde se guardó el contrato */
  openFolder: (directory, subfolder) =>
    ipcRenderer.invoke('open-folder', { directory, subfolder }),

  /** Limpia la carpeta base guardada (para elegir otra) */
  resetDirectory: () => ipcRenderer.invoke('reset-directory'),

  /** Devuelve la ruta de la carpeta base actual (o null) */
  getDirectory: () => ipcRenderer.invoke('get-directory'),
});
