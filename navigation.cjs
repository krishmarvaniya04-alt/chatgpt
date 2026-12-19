"use strict";

const { URL } = require("node:url");

function isWebUrl(value) {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      !parsed.username &&
      !parsed.password;
  } catch {
    return false;
  }
}

function normalizeAddress(input) {
  const text = String(input || "").trim();
  if (!text) throw new Error("Address ya search text likhiye.");

  if (/^(localhost|127(?:\.\d{1,3}){3})(:\d+)?(?:\/|$)/i.test(text)) {
    return "http://" + text;
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    const parsed = new URL(text);
    if (!isWebUrl(parsed.href)) throw new Error("Sirf http:// aur https:// addresses khole ja sakte hain.");
    return parsed.href;
  }

  if (/^[^\s/]+\.[^\s/]+(?:\/.*)?$/.test(text)) {
    return "https://" + text;
  }

  return "https://www.google.com/search?q=" + encodeURIComponent(text);
}

module.exports = { isWebUrl, normalizeAddress };
