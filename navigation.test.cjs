"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { isWebUrl, normalizeAddress } = require("../navigation.cjs");

test("allows only credential-free HTTP and HTTPS addresses", () => {
  assert.equal(isWebUrl("https://chatgpt.com/"), true);
  assert.equal(isWebUrl("http://localhost:8080/"), true);
  assert.equal(isWebUrl("javascript:alert(1)"), false);
  assert.equal(isWebUrl("file:///C:/private.txt"), false);
  assert.equal(isWebUrl("https://user:secret@example.com"), false);
});

test("normalizes website, local development and search inputs", () => {
  assert.equal(normalizeAddress("example.com/path"), "https://example.com/path");
  assert.equal(normalizeAddress("localhost:8080/"), "http://localhost:8080/");
  assert.equal(normalizeAddress("find my tabs"), "https://www.google.com/search?q=find%20my%20tabs");
});

test("rejects unsafe address schemes and embedded credentials", () => {
  assert.throws(() => normalizeAddress("javascript:alert(1)"));
  assert.throws(() => normalizeAddress("https://user:secret@example.com"));
});
