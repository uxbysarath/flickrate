const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { runInNewContext } = require("node:vm");
const read = (file) => readFileSync(resolve(__dirname, "..", "extension", file), "utf8");
const manifest = JSON.parse(read("manifest.json"));
const sender = {
  id: "fixture",
  frameId: 0,
  origin: "https://www.netflix.com",
  url: "https://www.netflix.com/browse",
  tab: { id: 12, windowId: 3 },
};
const search = { type: "imdb-search", value: "A & B? #2 + 2026" };

function background(fail = false) {
  let receive;
  const tabs = [];
  const chrome = {
    runtime: {
      id: sender.id,
      onMessage: {
        addListener(listener) {
          receive = listener;
        },
      },
    },
    tabs: {
      async create(options) {
        tabs.push({ ...options });
        if (fail) throw Error("Tab creation declined");
      },
    },
  };
  runInNewContext(read(manifest.background.service_worker), { chrome, URL, URLSearchParams });
  return { tabs, receive };
}

test("store manifest limits site access and uses a local worker without extra permissions", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, "1.1");
  assert.equal(manifest.version_name, undefined);
  assert.equal(manifest.minimum_chrome_version, "120");
  assert.ok(manifest.description.length <= 132);
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.action, undefined);
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(manifest.content_scripts[0].matches, [
    "https://*.netflix.com/*",
    "https://*.primevideo.com/*",
  ]);
  assert.equal(manifest.externally_connectable, undefined);
  assert.equal(manifest.background.service_worker, "background.js");
  assert.doesNotMatch(read("content.js"), /window\.open\(/);
});

test("worker reconstructs only canonical IMDb destinations in the sender window", async () => {
  const { tabs, receive } = background();
  for (const message of [search, { type: "imdb-title", value: "tt1160419" }]) {
    const result = await new Promise((resolve) =>
      assert.equal(receive(message, sender, resolve), true),
    );
    assert.equal(result, true);
  }
  assert.deepEqual(tabs, [
    { url: "https://www.imdb.com/find/?q=A+%26+B%3F+%232+%2B+2026", windowId: 3, active: true },
    { url: "https://www.imdb.com/title/tt1160419/", windowId: 3, active: true },
  ]);
});

test("worker ignores foreign senders, other sites, frames and non-tab contexts", () => {
  const { tabs, receive } = background();
  const badOrigins = [
    "https://notnetflix.com",
    "https://netflix.com.invalid",
    "http://netflix.com",
    "https://www.primevideo.com",
    "https://netflix.com:1234",
    "https://netflix.com@invalid.test",
  ];
  for (const patch of [
    { id: "different" },
    { frameId: 1 },
    { origin: "null" },
    { url: "malformed" },
    { url: undefined },
    { tab: null },
    { tab: { id: -1, windowId: 0 } },
    { tab: { id: 2 } },
    ...badOrigins.map((url) => ({ url, origin: new URL(url).origin })),
  ])
    assert.equal(receive(search, { ...sender, ...patch }, assert.fail), false);
  assert.deepEqual(tabs, []);
});

test("arbitrary destinations, extra fields and malformed payloads cannot create tabs", () => {
  const { tabs, receive } = background();
  for (const message of [
    null,
    {},
    "https://example.org",
    { type: "open", url: "https://www.imdb.com/" },
    { ...search, url: "https://example.org" },
    { type: "imdb-search", url: "javascript:void(0)" },
    ...[null, 42, [], {}, " ", "a\nb", "a".repeat(1025)].map((value) => ({ ...search, value })),
    ...[
      "tt123",
      "tt1234567/../",
      "tt1234567?next=bad",
      "https://www.imdb.com/title/tt1234567/",
    ].map((value) => ({ type: "imdb-title", value })),
  ])
    assert.equal(receive(message, sender, assert.fail), false);
  assert.deepEqual(tabs, []);
});

test("a worker failure reports false without creating a second tab", async () => {
  const { tabs, receive } = background(true);
  assert.equal(await new Promise((reply) => receive(search, sender, reply)), false);
  assert.equal(tabs.length, 1);
});
