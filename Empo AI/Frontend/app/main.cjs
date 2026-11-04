const { app, BrowserWindow, Menu, ipcMain, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

app.setName("Empo");
app.setDesktopName?.("empo.desktop");

const compact = !process.argv.includes("--desktop");
const prototypeDir = path.resolve(__dirname, "..", "..", "prototype");
const bridgeScript = path.join(prototypeDir, "api_server.py");

let bridgeProcess = null;
let bridgeInfo = null;
let bridgeError = "";
let bridgeReady = Promise.resolve(null);

function startBridge() {
  bridgeReady = new Promise((resolve) => {
    if (!fs.existsSync(bridgeScript)) {
      bridgeError = "The prototype bridge script is missing.";
      resolve(null);
      return;
    }

    const venvPython = path.join(prototypeDir, ".venv", "bin", "python");
    const python = fs.existsSync(venvPython) ? venvPython : "python3";
    let settled = false;
    let buffer = "";

    const finish = (info) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (info?.port && info?.token) {
        bridgeInfo = info;
        bridgeError = "";
        resolve(info);
      } else {
        bridgeError = info?.error || bridgeError || "The local AI bridge did not start.";
        resolve(null);
      }
    };

    const timer = setTimeout(() => finish(null), 20000);

    try {
      bridgeProcess = spawn(python, [bridgeScript], {
        cwd: prototypeDir,
        env: { ...process.env, PYTHONUNBUFFERED: "1" },
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      bridgeError = error.message || "Could not launch the local AI bridge.";
      finish(null);
      return;
    }

    bridgeProcess.stdout.setEncoding("utf8");
    bridgeProcess.stdout.on("data", (chunk) => {
      if (settled) return;
      buffer += chunk;
      const end = buffer.indexOf("\n");
      if (end < 0) return;
      const line = buffer.slice(0, end).trim();
      try {
        finish(JSON.parse(line));
      } catch {
        bridgeError = "The local AI bridge returned an unreadable handshake.";
        finish(null);
      }
    });

    bridgeProcess.stderr.setEncoding("utf8");
    bridgeProcess.stderr.on("data", (chunk) => {
      const text = chunk.trim();
      if (text) console.error(`[empo-bridge] ${text}`);
    });

    bridgeProcess.on("error", (error) => {
      bridgeError = error.message || "The local AI bridge could not start.";
      finish(null);
    });

    bridgeProcess.on("exit", (code) => {
      if (!settled) {
        bridgeError = `The local AI bridge exited (${code}).`;
        finish(null);
      }
      bridgeInfo = null;
      bridgeProcess = null;
    });
  });

  return bridgeReady;
}

async function bridgeFetch(route, payload, timeoutMs = 180000) {
  const info = bridgeInfo || (await bridgeReady);
  if (!info?.port) {
    throw new Error(bridgeError || "The local AI bridge is offline.");
  }
  let response;
  try {
    response = await fetch(`http://127.0.0.1:${info.port}${route}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-empo-token": info.token,
      },
      body: JSON.stringify(payload || {}),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new Error(
      error?.name === "TimeoutError"
        ? "The AI request timed out. Try a shorter question."
        : "The local AI bridge did not respond.",
    );
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `The AI bridge returned ${response.status}.`);
  }
  return data;
}

async function withTempUpload(name, data, extension, task) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "empo-upload-"));
  const safe = path.basename(String(name || "pasted-file")).replace(/[^A-Za-z0-9._-]+/g, "-");
  const fileName = safe.toLowerCase().endsWith(extension) ? safe : `${safe}${extension}`;
  const filePath = path.join(dir, fileName);
  await fsp.writeFile(filePath, Buffer.from(data));
  try {
    return await task(filePath);
  } finally {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function registerIpc() {
  ipcMain.handle("empo:ai-status", async () => {
    const info = bridgeInfo || (await bridgeReady);
    if (!info?.port) throw new Error(bridgeError || "The local AI bridge is offline.");
    const response = await fetch(`http://127.0.0.1:${info.port}/health`, {
      headers: { "x-empo-token": info.token },
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "The AI bridge health check failed.");
    return data;
  });

  ipcMain.handle("empo:ai-answer", (_event, payload) =>
    bridgeFetch("/answer", payload, 600000),
  );
  ipcMain.handle("empo:ai-generate", (_event, payload) =>
    bridgeFetch("/generate", payload, 300000),
  );
  ipcMain.handle("empo:ai-evaluate", (_event, payload) =>
    bridgeFetch("/evaluate", payload, 300000),
  );
  ipcMain.handle("empo:ai-add-source", (_event, filePath) =>
    bridgeFetch("/add-source", { path: filePath }, 600000),
  );
  ipcMain.handle("empo:ai-diagram", (_event, payload) => bridgeFetch("/diagram", payload));
  ipcMain.handle("empo:ai-figures", (_event, payload) => bridgeFetch("/figures", payload));
  ipcMain.handle("empo:ai-figure", (_event, payload) => bridgeFetch("/figure", payload));
  ipcMain.handle("empo:ai-mark-answers", (_event, payload) =>
    bridgeFetch("/mark-answers", payload, 600000),
  );
  ipcMain.handle("empo:ai-describe-image", (_event, filePath, prompt) =>
    bridgeFetch("/describe-image", { path: filePath, prompt }, 300000),
  );
  ipcMain.handle("empo:ai-add-source-bytes", async (_event, payload) => {
    const extension = path.extname(String(payload?.name || "")).toLowerCase() || ".pdf";
    return withTempUpload(payload?.name, payload?.data, extension, (filePath) =>
      bridgeFetch("/add-source", { path: filePath }, 600000),
    );
  });
  ipcMain.handle("empo:ai-describe-image-bytes", async (_event, payload, prompt) => {
    const type = String(payload?.type || "");
    const extension = type.includes("jpeg") ? ".jpg"
      : type.includes("webp") ? ".webp"
        : type.includes("tiff") ? ".tiff"
          : type.includes("bmp") ? ".bmp"
            : ".png";
    return withTempUpload(payload?.name, payload?.data, extension, (filePath) =>
      bridgeFetch("/describe-image", { path: filePath, prompt }, 300000),
    );
  });

  ipcMain.handle("empo:set-theme", (_event, mode) => {
    const background = mode === "dark" ? "#12100e" : "#faf9f5";
    for (const window of BrowserWindow.getAllWindows()) {
      window.setBackgroundColor(background);
    }
    return true;
  });
}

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
              "alert('Empo app v0.2\\nStandalone study app by Empirica.\\nAI: local bridge' + (window.empoAI ? ' available' : ' unavailable'))",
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
    backgroundColor: "#faf9f5",
    icon: path.join(__dirname, "assets", "icon.png"),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      preload: path.join(__dirname, "preload.cjs"),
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
    registerIpc();
    startBridge();
    createWindow();
    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("will-quit", () => {
    if (bridgeProcess) bridgeProcess.kill();
  });
}
