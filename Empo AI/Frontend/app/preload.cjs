const { contextBridge, ipcRenderer, webUtils } = require("electron");

// The renderer talks only to these narrow IPC calls. Provider keys and the
// local bridge token stay in the main process.
contextBridge.exposeInMainWorld("empoAI", {
  isElectron: true,
  status: () => ipcRenderer.invoke("empo:ai-status"),
  answer: (payload) => ipcRenderer.invoke("empo:ai-answer", payload),
  generate: (payload) => ipcRenderer.invoke("empo:ai-generate", payload),
  evaluate: (payload) => ipcRenderer.invoke("empo:ai-evaluate", payload),
  addSource: async (file) => {
    if (!file) throw new Error("Choose a source file first.");
    let filePath = "";
    try {
      filePath = webUtils.getPathForFile(file);
    } catch {
      filePath = "";
    }
    if (filePath) return ipcRenderer.invoke("empo:ai-add-source", filePath);
    // Clipboard files often have no path. Send the bytes and let the main
    // process stage a temp file for the Python bridge.
    const data = await file.arrayBuffer();
    return ipcRenderer.invoke("empo:ai-add-source-bytes", {
      name: file.name || "pasted-file",
      data,
    });
  },
  diagram: (payload) => ipcRenderer.invoke("empo:ai-diagram", payload),
  figures: (payload) => ipcRenderer.invoke("empo:ai-figures", payload),
  figure: (payload) => ipcRenderer.invoke("empo:ai-figure", payload),
  markAnswers: (payload) => ipcRenderer.invoke("empo:ai-mark-answers", payload),
  describeImage: async (file, prompt) => {
    if (!file) throw new Error("Choose an image first.");
    let filePath = "";
    try {
      filePath = webUtils.getPathForFile(file);
    } catch {
      filePath = "";
    }
    if (filePath) return ipcRenderer.invoke("empo:ai-describe-image", filePath, prompt);
    const data = await file.arrayBuffer();
    return ipcRenderer.invoke("empo:ai-describe-image-bytes", {
      name: file.name || "pasted-image.png",
      type: file.type || "image/png",
      data,
    }, prompt);
  },
  setTheme: (theme) => ipcRenderer.invoke("empo:set-theme", theme),
});
