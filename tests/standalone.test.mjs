import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import ratings from "../api/ratings.mjs";

// Optional differential run against the preserved, validated TypeScript route.
// Ordinary tests require only Node and have no dependency on that checkout.
const baseline = process.env.FLICKRATE_BASELINE;
const legacy = baseline && (await import(pathToFileURL(baseline)));
const endpoint = "https://flickrate-alpha.vercel.app/api/ratings";
const key = "only-a-fixture-key";
const movie = { Response: "True", Title: "Dune", imdbID: "tt1160419", Type: "movie" };
const series = { Response: "True", Title: "The Office", imdbID: "tt0386676", Type: "series" };
const episode = { Response: "True", Title: "Pilot", imdbID: "tt0664512", Type: "episode" };
const search = { Response: "True", Search: [series], totalResults: "1" };
const season = { Response: "True", Episodes: [episode] };
const json = (data) => () => Response.json(data);
const error = (Error) => ({ Response: "False", Error });
const unavailable = error("Ratings unavailable");
const limited = error("Request limit reached");

async function run(t, handler, method, query, reply) {
  const calls = [];
  const timeout = t.mock.method(AbortSignal, "timeout", () => new AbortController().signal);
  const mock = t.mock.method(globalThis, "fetch", async (url, { signal, cache, redirect }) => {
    calls.push({ url, cache, redirect, signal: signal === timeout.mock.calls.at(-1)?.result });
    return reply();
  });
  try {
    const response = await handler(new Request(endpoint + "?" + query, { method }));
    return {
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
      calls,
      timeouts: timeout.mock.calls.map((call) => call.arguments[0]),
    };
  } finally {
    mock.mock.restore();
    timeout.mock.restore();
  }
}

function check(name, { method = "GET", query = "", upstream, reply, status, data }) {
  test(name, async (t) => {
    const previous = process.env.OMDB_KEY;
    if (status === 503) delete process.env.OMDB_KEY;
    else process.env.OMDB_KEY = key;
    t.after(() => {
      if (previous === undefined) delete process.env.OMDB_KEY;
      else process.env.OMDB_KEY = previous;
    });
    const send = (handler) => run(t, handler, method, query, reply ?? json(data));
    const actual = await send(ratings.fetch);
    // The old route exported GET and OPTIONS. Next supplied the other methods.
    if (legacy && (method === "GET" || method === "OPTIONS")) {
      assert.deepEqual(actual, await send(legacy[method]));
    }
    assert.equal(actual.status, status);
    const expectedHeaders =
      status === 405
        ? {}
        : {
            "access-control-allow-origin": "*",
            "access-control-allow-methods": "GET, OPTIONS",
            "cache-control": "no-store",
          };
    if (status !== 204 && status !== 405) expectedHeaders["content-type"] = "application/json";
    assert.deepEqual(actual.headers, expectedHeaders);
    assert.equal(actual.body, data && method !== "HEAD" ? JSON.stringify(data) : "");
    assert.ok(!actual.body.includes(key));
    assert.deepEqual(actual.timeouts, upstream ? [6000] : []);
    assert.deepEqual(
      actual.calls,
      upstream
        ? [
            {
              url: "https://www.omdbapi.com/?" + upstream + "&apikey=" + key,
              signal: true,
              cache: "no-store",
              redirect: "error",
            },
          ]
        : [],
    );
  });
}

check("preflight needs no query or OMDb call", { method: "OPTIONS", status: 204 });
for (const method of ["POST", "PUT", "PATCH", "DELETE"])
  check(method + " rejects without OMDb", { method, status: 405, query: "t=Dune" });
check("HEAD preserves GET headers without a body", {
  method: "HEAD",
  query: "t=Dune",
  upstream: "t=Dune",
  status: 200,
  data: movie,
});
check("HEAD preserves validation status", { method: "HEAD", status: 400 });

for (const [query, upstream, data] of [
  ["t=Dune&type=movie&y=2021", "t=Dune&type=movie&y=2021", movie],
  ["t=Dune&type=movie", "t=Dune&type=movie", movie],
  ["s=The+Office&type=series&y=2005", "s=The+Office&type=series&y=2005", search],
  ["&s=The%20Office&type=series", "s=The+Office&type=series", search],
  ["&i=tt0386676", "i=tt0386676", series],
  ["t=The+Office&Season=1&Episode=1", "t=The+Office&Season=1&Episode=1", episode],
  [
    "search=The+Office&year=2005&type=series&page=2",
    "s=The+Office&y=2005&type=series&page=2",
    search,
  ],
  ["imdbID=tt0386676&season=0", "i=tt0386676&Season=0", season],
  ["imdbID=tt0386676&Season=1&episode=1", "i=tt0386676&Season=1&Episode=1", episode],
  ["title=%20Caf%C3%A9%20%26%20%2B%20", "t=Caf%C3%A9+%26+%2B", movie],
  ["t=" + "x".repeat(300), "t=" + "x".repeat(300), movie],
])
  check("lookup " + query.slice(0, 64), { query, upstream, status: 200, data });

for (const query of [
  "",
  "t=%20",
  "s=%00film",
  "title=test%0A",
  "t=" + "x".repeat(301),
  "q=x",
  "constructor=x",
  "i=tt123456",
  "i=tt12345678901",
  "s=x&t=y",
  "t=x&title=x",
  "s=x&s=x",
  "t=x&type=movie&season=0",
  "s=x&year=0999",
  "t=x&y=3000",
  "t=x&y=2000&year=2000",
  "s=x&page=01",
  "s=x&page=101",
  "t=x&page=1",
  "s=x&Season=1",
  "t=x&season=1000",
  "t=x&Episode=1",
  "t=x&season=0&episode=10000",
  "t=x&Season=1&season=2",
  "t=x&apikey=other",
])
  check("invalid " + query.slice(0, 64), {
    query,
    status: 400,
    data: error("Invalid ratings query"),
  });

check("missing server key", { query: "t=Dune", status: 503, data: unavailable });
for (const [name, reply, status, data] of [
  [
    "timeout",
    () => {
      throw new DOMException(key, "TimeoutError");
    },
    502,
    unavailable,
  ],
  ["non-JSON", () => new Response("<html>" + key), 502, unavailable],
  ["HTTP quota", () => new Response(key, { status: 429 }), 429, limited],
  ["provider quota", json(error("Request limit reached!")), 429, limited],
  ["HTTP failure", () => new Response(key, { status: 500 }), 502, unavailable],
  ["provider diagnostic", json(error(key)), 502, unavailable],
  ["nested credential echo", json({ ...movie, extra: { debug: key } }), 502, unavailable],
  ["missing ID", json({ Response: "True", Title: "Dune" }), 502, unavailable],
  ["no episode", json(error("Episode not found!")), 200, error("Movie not found!")],
  ["too broad", json(error("Too many results!")), 200, error("Too many results.")],
])
  check(name, { query: "t=Dune", upstream: "t=Dune", reply, status, data });

for (const [query, malformed] of [
  ["s=x", movie],
  ["s=x", { ...search, totalResults: "unknown" }],
  ["s=x", { ...search, Search: null }],
  ["t=x&Season=0", movie],
])
  check("malformed response " + JSON.stringify(malformed), {
    query,
    upstream: query,
    reply: json(malformed),
    status: 502,
    data: unavailable,
  });
