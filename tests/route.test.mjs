import test from "node:test";
import assert from "node:assert/strict";
import ratings from "../api/ratings.mjs";

const key = "fixture-key-only";
const request = (q) => ratings.fetch(new Request("https://local.test/api/ratings?" + q));
const detail = { Response: "True", imdbID: "tt1160419", Title: "Dune" };

test.beforeEach(() => {
  process.env.OMDB_KEY = key;
});
test.afterEach(() => {
  test.mock.restoreAll();
});

test("preflight supports the v1 content script", async () => {
  const response = await ratings.fetch(
    new Request("https://local.test/api/ratings", { method: "OPTIONS" }),
  );
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "*");
});
for (const [query, expected, payload] of [
  ["i=tt1160419&y=2021", "i=tt1160419&y=2021", detail],
  ["imdbID=tt1160419&year=2021", "i=tt1160419&y=2021", detail],
  [
    "s=Dune&type=series&page=100&y=2021",
    "s=Dune&type=series&page=100&y=2021",
    { Response: "True", Search: [detail], totalResults: "1" },
  ],
  ["title=A%26B%3F%23%2B&type=movie", "t=A%26B%3F%23%2B&type=movie", detail],
  ["t=Show&Season=1&Episode=2", "t=Show&Season=1&Episode=2", detail],
  ["imdbID=tt1160419&season=0&episode=3", "i=tt1160419&Season=0&Episode=3", detail],
  ["i=tt1160419&Season=3", "i=tt1160419&Season=3", { Response: "True", Episodes: [] }],
]) {
  test(query, async (t) => {
    const mock = t.mock.method(globalThis, "fetch", async () => Response.json(payload));
    const res = await request(query);
    assert.equal(
      mock.mock.calls[0].arguments[0],
      "https://www.omdbapi.com/?" + expected + "&apikey=" + key,
    );
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), payload);
  });
}
test("reject malformed, mixed or duplicate parameters before fetch", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => {
    throw Error();
  });
  for (const q of [
    "",
    "t=%20",
    "i=tt3",
    "i=tt1234567&t=x",
    "s=x&s=y",
    "t=x&page=1",
    "search=x&page=101",
    "s=x&page=0",
    "s=x&type=book",
    "t=x&year=20",
    "t=x&year=2001&y=2002",
    "s=x&Season=2",
    "t=x&Episode=5",
    "t=x&Season=-1",
    "t=x&Season=1&Episode=0",
    "t=x&apikey=x",
  ]) {
    assert.equal((await request(q)).status, 400, q);
  }
  assert.equal(mock.mock.callCount(), 0);
});
test("missing configuration", async () => {
  delete process.env.OMDB_KEY;
  assert.equal((await request("t=x")).status, 503);
});
test("separate misses from temporary failures and suppress diagnostics", async (t) => {
  const responses = [
    [Response.json({ Response: "False", Error: "Movie not found!" }), 200],
    [Response.json({ Response: "False", Error: "Too many results." }), 200],
    [Response.json({ Response: "False", Error: "Request limit reached!" }), 429],
    [new Response(key, { status: 429 }), 429],
    [new Response(key, { status: 500 }), 502],
    [Response.json({ Response: "False", Error: key }), 502],
    [Response.json({ ...detail, debug: key }), 502],
    [Response.json({ Response: "True" }), 502],
    [new Response("bad json"), 502],
    [null, 502],
  ];
  const mock = t.mock.method(globalThis, "fetch");
  for (const [body, status] of responses) {
    mock.mock.mockImplementation(async () => {
      if (!body) throw Error(key);
      return body;
    });
    const res = await request("t=x");
    assert.equal(res.status, status);
    assert.equal((await res.text()).includes(key), false);
  }
});
