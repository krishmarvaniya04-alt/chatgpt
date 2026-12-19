"use strict";

const { app, BrowserWindow, WebContentsView, dialog, ipcMain, Menu } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { URL } = require("node:url");
const { isWebUrl, normalizeAddress } = require("./navigation.cjs");

const UI_HOST = "127.0.0.1";
const UI_PORT = 8080;
const UI_HEIGHT = 120;
const START_URL = "https://chatgpt.com/";

let mainWindow;
let server;
let tabs = [];
let activeId = null;
let quitting = false;

app.setName("Orbit Browser");
app.setAppUserModelId("com.orbit.browser");

function statePath() {
  return path.join(app.getPath("userData"), "browser-state.json");
}

function saveSavedTabs() {
  try {
    const saved = tabs.map((tab) => ({
      id: tab.id,
      partitionId: tab.partitionId,
      independent: tab.independent,
      title: tab.title,
      url: tab.url
    }));
    fs.mkdirSync(path.dirname(statePath()), { recursive: true });
    fs.writeFileSync(statePath(), JSON.stringify({ tabs: saved, activeId }, null, 2), "utf8");
  } catch (error) {
    notifyError("Workspace save nahi ho paya: " + error.message);
  }
}

function readSavedTabs() {
  try {
    const saved = JSON.parse(fs.readFileSync(statePath(), "utf8"));
    if (!Array.isArray(saved.tabs)) return { tabs: [], activeId: null };
    const restored = saved.tabs.filter((tab) =>
      tab &&
      /^[a-f0-9-]{36}$/i.test(tab.id) &&
      /^[a-f0-9-]{36}$/i.test(tab.partitionId) &&
      typeof tab.url === "string" &&
      isWebUrl(tab.url)
    ).map((tab) => ({
      id: tab.id,
      partitionId: tab.partitionId,
      independent: tab.independent !== false,
      title: typeof tab.title === "string" ? tab.title.slice(0, 100) : "New isolated tab",
      url: tab.url
    }));
    return {
      tabs: restored,
      activeId: restored.some((tab) => tab.id === saved.activeId) ? saved.activeId : (restored[0] && restored[0].id)
    };
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Could not restore saved browser tabs:", error);
    return { tabs: [], activeId: null };
  }
}

function notifyError(message) {
  notify(message, "error");
}

function notify(message, type) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("browser:toast", { message, type });
  } else {
    const output = type === "error" ? console.error : console.info;
    output(message);
  }
}

function sendState() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoading()) return;
  const visibleTabs = tabs.map((tab) => {
    const contents = tab.view.webContents;
    return {
      id: tab.id,
      independent: tab.independent,
      title: tab.title || "New isolated tab",
      url: tab.url,
      host: (() => {
        try { return new URL(tab.url).hostname.replace(/^www\./, ""); } catch { return ""; }
      })(),
      loading: contents.isLoading(),
      canGoBack: contents.navigationHistory.canGoBack(),
      canGoForward: contents.navigationHistory.canGoForward()
    };
  });
  mainWindow.webContents.send("browser:state", { tabs: visibleTabs, activeId });
}

function layoutViews() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const { width, height } = mainWindow.getContentBounds();
  tabs.forEach((tab) => {
    tab.view.setBounds({
      x: 0,
      y: UI_HEIGHT,
      width,
      height: Math.max(0, height - UI_HEIGHT)
    });
    tab.view.setVisible(tab.id === activeId);
  });
}

function makeTabRecord(id, partitionId, title, url, independent) {
  const tab = {
    id: id || crypto.randomUUID(),
    partitionId: partitionId || crypto.randomUUID(),
    independent: independent === undefined ? !partitionId : independent,
    title: title || "ChatGPT",
    url: url || START_URL,
    view: null
  };
  const view = new WebContentsView({
    webPreferences: {
      partition: "persist:orbit-" + tab.partitionId,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  });
  tab.view = view;
  registerBrowserShortcuts(view);

  view.webContents.setWindowOpenHandler(({ url: target }) => {
    if (isWebUrl(target)) {
      createTab(target, tab.partitionId);
    } else {
      notifyError("Is link ka protocol supported nahi hai.");
    }
    return { action: "deny" };
  });

  view.webContents.on("context-menu", (_event, params) => {
    if (!mainWindow) return;
    const template = [];
    if (params.linkURL && isWebUrl(params.linkURL)) {
      template.push({
        label: "Open link in new isolated tab",
        click: () => createTab(params.linkURL)
      });
      template.push({ type: "separator" });
    }
    template.push(
      { label: "Back", enabled: view.webContents.navigationHistory.canGoBack(), click: () => view.webContents.navigationHistory.goBack() },
      { label: "Forward", enabled: view.webContents.navigationHistory.canGoForward(), click: () => view.webContents.navigationHistory.goForward() },
      { label: "Reload", click: () => view.webContents.reload() }
    );
    if (params.isEditable || params.selectionText) template.push({ type: "separator" });
    if (params.isEditable) {
      template.push({ role: "cut" }, { role: "paste" });
    }
    if (params.selectionText || params.isEditable) {
      template.push({ role: "copy" }, { role: "selectAll" });
    }
    Menu.buildFromTemplate(template).popup({ window: mainWindow });
  });

  const blockUnsafeNavigation = (event, target) => {
    if (!isWebUrl(target)) {
      event.preventDefault();
      notifyError("Sirf http:// aur https:// pages supported hain.");
    }
  };
  view.webContents.on("will-navigate", blockUnsafeNavigation);
  view.webContents.on("will-redirect", blockUnsafeNavigation);
  view.webContents.on("page-title-updated", (_event, title) => {
    tab.title = String(title || tab.title).slice(0, 100);
    saveSavedTabs();
    sendState();
  });
  view.webContents.on("did-navigate", (_event, url) => {
    if (isWebUrl(url)) tab.url = url;
    saveSavedTabs();
    sendState();
  });
  view.webContents.on("did-navigate-in-page", (_event, url) => {
    if (isWebUrl(url)) tab.url = url;
    sendState();
  });
  view.webContents.on("did-start-loading", sendState);
  view.webContents.on("did-stop-loading", sendState);
  view.webContents.on("did-fail-load", (_event, code, description, validatedURL, isMainFrame) => {
    if (isMainFrame && code !== -3) {
      notifyError("Page load nahi hua: " + description + " (" + validatedURL + ")");
    }
    sendState();
  });
  view.webContents.on("render-process-gone", (_event, details) => {
    notifyError("Page process band ho gaya: " + details.reason);
  });
  return tab;
}

function activateTab(id) {
  if (!tabs.some((tab) => tab.id === id)) return;
  activeId = id;
  layoutViews();
  const tab = activeTab();
  if (tab) tab.view.webContents.focus();
  saveSavedTabs();
  sendState();
}

function createTab(address, inheritedPartitionId) {
  const safeUrl = address ? normalizeAddress(address) : START_URL;
  const tab = makeTabRecord(null, inheritedPartitionId, "ChatGPT", safeUrl);
  tabs.push(tab);
  mainWindow.contentView.addChildView(tab.view);
  activateTab(tab.id);
  layoutViews();
  tab.view.webContents.loadURL(safeUrl).catch((error) => {
    notifyError("Page open nahi hua: " + error.message);
  });
  return tab;
}

function closeTab(id) {
  const index = tabs.findIndex((tab) => tab.id === id);
  if (index < 0) return;
  const tab = tabs[index];

  if (tabs.length === 1) {
    const replacement = makeTabRecord(null, null, "ChatGPT", START_URL);
    tabs.push(replacement);
    mainWindow.contentView.addChildView(replacement.view);
    activeId = replacement.id;
    layoutViews();
    replacement.view.webContents.loadURL(START_URL).catch((error) => {
      notifyError("New tab open nahi hua: " + error.message);
    });
  } else if (activeId === id) {
    const replacement = tabs[index - 1] || tabs[index + 1];
    activeId = replacement.id;
  }

  tabs = tabs.filter((entry) => entry.id !== id);
  mainWindow.contentView.removeChildView(tab.view);
  tab.view.webContents.close();
  layoutViews();
  const active = activeTab();
  if (active) active.view.webContents.focus();
  saveSavedTabs();
  sendState();
}

function activeTab() {
  return tabs.find((tab) => tab.id === activeId);
}

function cycleTab(offset) {
  if (tabs.length < 2) return;
  const currentIndex = tabs.findIndex((tab) => tab.id === activeId);
  const nextIndex = (currentIndex + offset + tabs.length) % tabs.length;
  activateTab(tabs[nextIndex].id);
}

function registerBrowserShortcuts(view) {
  view.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const key = input.key.toLowerCase();
    const modifier = input.control || input.meta;

    if (modifier && key === "t") {
      event.preventDefault();
      createTab(START_URL);
    } else if (modifier && key === "w") {
      event.preventDefault();
      closeTab(activeId);
    } else if (modifier && key === "l") {
      event.preventDefault();
      mainWindow.webContents.focus();
      mainWindow.webContents.send("browser:focus-address");
    } else if (modifier && key === "r") {
      event.preventDefault();
      view.webContents.reload();
    } else if (modifier && key === "tab") {
      event.preventDefault();
      cycleTab(input.shift ? -1 : 1);
    } else if (modifier && /^[1-8]$/.test(key)) {
      event.preventDefault();
      const tab = tabs[Number(key) - 1];
      if (tab) activateTab(tab.id);
    } else if (modifier && key === "9") {
      event.preventDefault();
      if (tabs.length) activateTab(tabs[tabs.length - 1].id);
    } else if (input.alt && key === "arrowleft" && view.webContents.navigationHistory.canGoBack()) {
      event.preventDefault();
      view.webContents.navigationHistory.goBack();
    } else if (input.alt && key === "arrowright" && view.webContents.navigationHistory.canGoForward()) {
      event.preventDefault();
      view.webContents.navigationHistory.goForward();
    }
  });
}

async function navigateActive(address) {
  const tab = activeTab();
  if (!tab) return;
  const url = normalizeAddress(address);
  await tab.view.webContents.loadURL(url);
}

function assertUiSender(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents) {
    throw new Error("Browser command was rejected: untrusted sender.");
  }
}

function setupIpc() {
  ipcMain.handle("browser:get-state", (event) => {
    assertUiSender(event);
    const visibleTabs = tabs.map((tab) => ({
      id: tab.id,
      independent: tab.independent,
      title: tab.title,
      url: tab.url,
      host: (() => { try { return new URL(tab.url).hostname.replace(/^www\./, ""); } catch { return ""; } })(),
      loading: tab.view.webContents.isLoading(),
      canGoBack: tab.view.webContents.navigationHistory.canGoBack(),
      canGoForward: tab.view.webContents.navigationHistory.canGoForward()
    }));
    return { tabs: visibleTabs, activeId };
  });
  ipcMain.handle("browser:create-tab", (event, address) => {
    assertUiSender(event);
    return createTab(typeof address === "string" ? address : START_URL)?.id || null;
  });
  ipcMain.handle("browser:activate-tab", (event, id) => {
    assertUiSender(event);
    activateTab(id);
  });
  ipcMain.handle("browser:close-tab", (event, id) => {
    assertUiSender(event);
    closeTab(id);
  });
  ipcMain.handle("browser:navigate", async (event, address) => {
    assertUiSender(event);
    try {
      await navigateActive(address);
    } catch (error) {
      notifyError(error.message);
    }
  });
  ipcMain.handle("browser:go-back", (event) => {
    assertUiSender(event);
    const tab = activeTab();
    if (tab && tab.view.webContents.navigationHistory.canGoBack()) tab.view.webContents.navigationHistory.goBack();
  });
  ipcMain.handle("browser:go-forward", (event) => {
    assertUiSender(event);
    const tab = activeTab();
    if (tab && tab.view.webContents.navigationHistory.canGoForward()) tab.view.webContents.navigationHistory.goForward();
  });
  ipcMain.handle("browser:reload", (event) => {
    assertUiSender(event);
    const tab = activeTab();
    if (!tab) return;
    if (tab.view.webContents.isLoading()) tab.view.webContents.stop();
    else tab.view.webContents.reload();
  });
  ipcMain.handle("browser:clear-session", async (event) => {
    assertUiSender(event);
    const tab = activeTab();
    if (!tab) return;
    const currentUrl = tab.url;
    await tab.view.webContents.session.clearStorageData();
    await tab.view.webContents.session.clearCache();
    await tab.view.webContents.loadURL(currentUrl);
    notify("Is tab ka cookies, cache aur site data clear kar diya.", "success");
  });
  ipcMain.handle("window:minimize", (event) => {
    assertUiSender(event);
    mainWindow.minimize();
  });
  ipcMain.handle("window:toggle-maximize", (event) => {
    assertUiSender(event);
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle("window:close", (event) => {
    assertUiSender(event);
    mainWindow.close();
  });
}

function startUiServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer((request, response) => {
      if (request.method !== "GET" || (request.url !== "/" && request.url !== "/index.html" && request.url !== "/renderer.js")) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Not found");
        return;
      }
      const fileName = request.url === "/renderer.js" ? "renderer.js" : "index.html";
      const contentType = fileName.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8";
      response.writeHead(200, {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self';"
      });
      fs.createReadStream(path.join(__dirname, fileName)).pipe(response);
    });
    server.once("error", reject);
    server.listen(UI_PORT, UI_HOST, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 940,
    minWidth: 850,
    minHeight: 600,
    backgroundColor: "#171b29",
    title: "Orbit Browser",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.on("resize", layoutViews);
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  return mainWindow.loadURL("http://" + UI_HOST + ":" + UI_PORT + "/");
}

async function startBrowser() {
  try {
    await startUiServer();
    await createWindow();
    const saved = readSavedTabs();
    tabs = saved.tabs.map((entry) =>
      makeTabRecord(entry.id, entry.partitionId, entry.title, entry.url, entry.independent)
    );
    if (tabs.length) {
      activeId = saved.activeId || tabs[0].id;
      tabs.forEach((tab) => {
        mainWindow.contentView.addChildView(tab.view);
        tab.view.webContents.loadURL(tab.url).catch((error) => {
          notifyError("Saved tab open nahi hua: " + error.message);
        });
      });
      layoutViews();
      const active = activeTab();
      if (active) active.view.webContents.focus();
      sendState();
    } else {
      createTab(START_URL);
    }
    saveSavedTabs();
  } catch (error) {
    const message = error.code === "EADDRINUSE"
      ? "Port 8080 pehle se use ho raha hai. Use free karke dobara npm start chalaiye."
      : "Orbit Browser start nahi hua: " + error.message;
    dialog.showErrorBox("Orbit Browser", message);
    app.quit();
  }
}

const hasSingleInstance = app.requestSingleInstanceLock();
if (!hasSingleInstance) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app.whenReady().then(() => {
    setupIpc();
    return startBrowser();
  });
  app.on("before-quit", () => {
    quitting = true;
    saveSavedTabs();
    if (server) server.close();
  });
  app.on("window-all-closed", () => {
    if (!quitting) app.quit();
  });
}
