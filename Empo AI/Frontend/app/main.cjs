const { app, BrowserWindow, Menu, shell } = require("electron");
const path = require("node:path");

app.setName("Empo");
app.setDesktopName?.("empo.desktop");

const compact = !process.argv.includes("--desktop");

function buildMenu() {
  const template = [
    {
      label: "File",
      submenu: [
        {
          label: "New conversation",
          accelerator: "CmdOrCtrl+N",
          click: (_item, focusedWindow) => {
            focusedWindow?.webContents.executeJavaScript(
              "document.getElementById('newChatBtn')?.click()",
            );
          },
        },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Help",
      submenu: [
        {
          label: "About Empo",
          click: (_item, focusedWindow) => {
            focusedWindow?.webContents.executeJavaScript(
              "alert('Empo app v0.1\\nStandalone UI preview by Empirica.\\nAI not connected yet.')",
            );
          },
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const window = new BrowserWindow({
    width: compact ? 430 : 1240,
    height: compact ? 880 : 840,
    minWidth: 360,
    minHeight: 620,
    title: "Empo",
    backgroundColor: "#FAF9F5",
    icon: path.join(__dirname, "assets", "icon.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  window.loadFile(path.join(__dirname, "index.html"));
  window.once("ready-to-show", () => window.show());

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (url === window.webContents.getURL()) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });

  return window;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window) return;
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
