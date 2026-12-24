const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
    selectFilesOrFolder: (type) => ipcRenderer.invoke("select-files-or-folder", type),
    convertToWebp: (options) => ipcRenderer.invoke("convert-to-webp", options),
    downloadWebp: (files) => ipcRenderer.invoke("download-webp", files),
    minifyFiles: (files) => ipcRenderer.invoke("minify-files", files),
    downloadMinified: (files) => ipcRenderer.invoke("download-minified", files),
    isDirectory: (filePath) => ipcRenderer.invoke("is-directory", filePath),
    readDirImages: (folderPath) => ipcRenderer.invoke("read-dir-images", folderPath),
    readDirPhp: (folderPath) => ipcRenderer.invoke("read-dir-php", folderPath),
    beautifyFiles: (files) => ipcRenderer.invoke("beautify-files", files),
    downloadBeautified: (files) => ipcRenderer.invoke("download-beautified", files),
    convertToWp: (filePaths) => ipcRenderer.invoke("convert-to-wp", filePaths),
    downloadWp: (files) => ipcRenderer.invoke("download-wp", files),
    selectSaveFolder: () => ipcRenderer.invoke("select-save-folder"),
    createWpTheme: (options) => ipcRenderer.invoke("create-wp-theme", options),
    createTemplate: (options) => ipcRenderer.invoke("create-template", options),
    submitErrorReport: (data) => ipcRenderer.invoke("submit-error-report", data),
    saveJsonFile: (defaultName, content) => ipcRenderer.invoke("save-json-file", { defaultName, content }),
    openPluginDownload: () => ipcRenderer.invoke("open-plugin-download"),

    // WP Content
    parseWpTemplate: (filePath, options) => ipcRenderer.invoke("parse-wp-template", filePath, options),
    fetchPage: (url) => ipcRenderer.invoke("fetch-page", url),
    exportWpContent: (options) => ipcRenderer.invoke("export-wp-content", options),
    openContentPluginDownload: () => ipcRenderer.invoke("open-content-plugin-download"),

    // Ruta real de un archivo soltado en la ventana (drag & drop).
    // Electron >= 32 eliminó File.path; webUtils es la vía oficial y solo
    // existe desde la 29, de ahí el fallback.
    getDroppedPath: (file) => {
        if (webUtils && typeof webUtils.getPathForFile === "function") {
            return webUtils.getPathForFile(file);
        }
        return file.path || "";
    },

    // Actualizaciones
    updater: {
        getVersion: () => ipcRenderer.invoke("updater:get-version"),
        check: () => ipcRenderer.invoke("updater:check"),
        download: () => ipcRenderer.invoke("updater:download"),
        install: () => ipcRenderer.invoke("updater:install"),
        onStatus: (callback) => ipcRenderer.on("updater:status", (_event, data) => callback(data)),
    },
});