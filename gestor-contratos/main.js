const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs   = require('fs');

let mainWindow;
let carpetaBase = null; // recuerda la carpeta elegida durante la sesión

function createWindow() {
  mainWindow = new BrowserWindow({
    width:  1280,
    height: 920,
    minWidth:  900,
    minHeight: 650,
    icon: path.join(__dirname, 'logo-sucoope.png'),
    title: 'Gestor de Contratos — SUCOOPE R.L.',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      devTools: false          // desactivar DevTools en producción
    }
  });

  // Sin barra de menú nativa (la app tiene su propia UI)
  mainWindow.setMenuBarVisibility(false);

  mainWindow.loadFile('index.html');
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ── IPC: seleccionar carpeta base ────────────────────────────────────────────
ipcMain.handle('select-directory', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title:       'Seleccionar carpeta base para los contratos',
    buttonLabel: 'Usar esta carpeta',
    properties:  ['openDirectory', 'createDirectory']
  });
  if (!result.canceled && result.filePaths.length > 0) {
    carpetaBase = result.filePaths[0];
    return carpetaBase;
  }
  return null;
});

// ── IPC: guardar archivo en subcarpeta ───────────────────────────────────────
ipcMain.handle('save-file', async (event, { arrayBuffer, filename, subfolder }) => {
  // Si no hay carpeta base, pedir al usuario que elija una
  if (!carpetaBase) {
    const result = await dialog.showOpenDialog(mainWindow, {
      title:       'Seleccionar carpeta base para los contratos',
      buttonLabel: 'Guardar aquí',
      properties:  ['openDirectory', 'createDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { success: false, error: 'Operación cancelada por el usuario.' };
    }
    carpetaBase = result.filePaths[0];
  }

  try {
    // Crear subcarpeta si no existe
    const subDir   = path.join(carpetaBase, subfolder);
    if (!fs.existsSync(subDir)) fs.mkdirSync(subDir, { recursive: true });

    // Escribir el archivo
    const filePath = path.join(subDir, filename);
    const buffer   = Buffer.from(arrayBuffer);
    fs.writeFileSync(filePath, buffer);

    return { success: true, path: filePath, directory: carpetaBase, subfolder };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

// ── IPC: abrir carpeta en el Explorador de Windows ───────────────────────────
ipcMain.handle('open-folder', async (event, { directory, subfolder }) => {
  const targetDir = subfolder ? path.join(directory, subfolder) : directory;
  if (fs.existsSync(targetDir)) {
    shell.openPath(targetDir);
    return true;
  }
  return false;
});

// ── IPC: resetear carpeta base (para cambiar de carpeta) ─────────────────────
ipcMain.handle('reset-directory', () => {
  carpetaBase = null;
  return true;
});

// ── IPC: obtener carpeta base actual ─────────────────────────────────────────
ipcMain.handle('get-directory', () => carpetaBase);
