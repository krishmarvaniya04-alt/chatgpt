"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const { app, BrowserWindow, WebContentsView, session } = require("electron");

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.removeListener("error", reject);
      resolve(server.address().port);
    });
  });
}

function loadPage(view, url) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timed out loading test page.")), 10000);
    view.webContents.once("did-finish-load", () => {
      clearTimeout(timeout);
      resolve();
    });
    view.webContents.once("did-fail-load", (_event, code, description) => {
      if (code === -3) return;
      clearTimeout(timeout);
      reject(new Error(description));
    });
    view.webContents.loadURL(url).catch(reject);
  });
}

app.whenReady().then(async () => {
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end("<!doctype html><title>Session test</title><body>Session test</body>");
  });
  let window;
  const views = [];
  const partitions = [];

  try {
    const port = await listen(server);
    const origin = "http://127.0.0.1:" + port + "/";
    window = new BrowserWindow({ show: false, width: 400, height: 300 });
    const partitionA = "persist:orbit-test-a-" + crypto.randomUUID();
    const partitionB = "persist:orbit-test-b-" + crypto.randomUUID();
    partitions.push(partitionA, partitionB);
    const viewA = new WebContentsView({ webPreferences: { partition: partitionA, sandbox: true } });
    const viewB = new WebContentsView({ webPreferences: { partition: partitionB, sandbox: true } });
    views.push(viewA, viewB);
    window.contentView.addChildView(viewA);
    window.contentView.addChildView(viewB);
    await Promise.all([loadPage(viewA, origin), loadPage(viewB, origin)]);

    await viewA.webContents.executeJavaScript("document.cookie = 'account=first; path=/; SameSite=Lax'");
    assert.match(await viewA.webContents.executeJavaScript("document.cookie"), /account=first/);
    assert.doesNotMatch(await viewB.webContents.executeJavaScript("document.cookie"), /account=first/);

    await viewB.webContents.executeJavaScript("document.cookie = 'account=second; path=/; SameSite=Lax'");
    assert.match(await viewA.webContents.executeJavaScript("document.cookie"), /account=first/);
    assert.match(await viewB.webContents.executeJavaScript("document.cookie"), /account=second/);

    await session.fromPartition(partitionA).cookies.flushStore();
    viewA.webContents.close();
    const restoredView = new WebContentsView({ webPreferences: { partition: partitionA, sandbox: true } });
    views.push(restoredView);
    window.contentView.addChildView(restoredView);
    await loadPage(restoredView, origin);
    assert.match(await restoredView.webContents.executeJavaScript("document.cookie"), /account=first/);
    console.log("Session isolation verified: each tab has its own cookies.");
    process.exitCode = 0;
  } catch (error) {
    console.error("Session isolation test failed:", error);
    process.exitCode = 1;
  } finally {
    views.forEach((view) => {
      if (view.webContents && !view.webContents.isDestroyed()) view.webContents.close();
    });
    await Promise.all(partitions.map((partition) => session.fromPartition(partition).clearStorageData()));
    if (window && !window.isDestroyed()) window.close();
    await new Promise((resolve) => server.close(resolve));
    app.quit();
  }
});
