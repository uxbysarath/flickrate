const test = require("node:test");
const assert = require("node:assert/strict");
const createLookup = require("../extension/ratings.js");
const query = { title: "Dune", type: "movie", year: "2021" };
const film = { Title: "Dune", Type: "movie", Year: "2021", imdbID: "tt1160419", Response: "True" };
const search = { Response: "True", Search: [film], totalResults: "1" };
const ok = () => Response.json(search);
test("in-flight sharing, verified TTL and stale refresh", async () => {
  let now = 0,
    count = 0;
  const lookup = createLookup(
    async (url) => {
      count++;
      return url.includes("imdbID") ? Response.json(film) : ok();
    },
    () => now,
  );
  const a = lookup(query);
  assert.equal(a, lookup({ ...query }));
  assert.equal((await a).kind, "matched");
  now = 1799999;
  await lookup(query);
  assert.equal(count, 2);
  now++;
  await lookup(query);
  assert.equal(count, 4);
});
test("offline and malformed responses retry on reopen after ten seconds", async () => {
  for (const failure of [
    () => {
      throw Error("offline");
    },
    () => new Response("{"),
    () => Response.json({ bad: true }),
  ]) {
    let now = 0,
      count = 0;
    const lookup = createLookup(
      async (url) =>
        ++count === 1 ? failure() : url.includes("imdbID") ? Response.json(film) : ok(),
      () => now,
    );
    assert.equal((await lookup(query)).kind, "error");
    await lookup(query);
    assert.equal(count, 1);
    now += 10000;
    assert.equal((await lookup(query)).kind, "matched");
  }
});
test("negative TTL expires and size stays bounded", async () => {
  let now = 0,
    count = 0;
  const lookup = createLookup(
    async () => {
      count++;
      return Response.json({ Response: "False", Error: "Movie not found!" });
    },
    () => now,
  );
  await lookup(query);
  await lookup(query);
  assert.equal(count, 1);
  now += 60000;
  await lookup(query);
  assert.equal(count, 2);
  for (let i = 0; i < 200; i++) await lookup({ title: String(i) });
  await lookup(query);
  assert.equal(count, 203);
});
test("429 stops other titles for a minute, server error retries once", async () => {
  let now = 0,
    count = 0;
  const lookup = createLookup(
    async () => new Response("", { status: ++count === 1 ? 429 : 503 }),
    () => now,
    async () => {},
  );
  assert.equal((await lookup(query)).kind, "error");
  await lookup({ title: "Other" });
  assert.equal(count, 1);
  now = 60000;
  assert.equal((await lookup(query)).kind, "error");
  assert.equal(count, 3);
});
test("four concurrent calls, bounded queue, simultaneous episodes share parent", async () => {
  let count = 0,
    max = 0,
    active = 0;
  const lookup = createLookup(async (url) => {
    count++;
    max = Math.max(max, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    const show = { ...film, Type: "series" };
    return Response.json(
      url.includes("Episode=")
        ? { Response: "False", Error: "Episode not found!" }
        : url.includes("imdbID")
          ? show
          : { ...search, Search: [show] },
    );
  });
  await Promise.all(
    [1, 2, 3].map((episode) =>
      lookup({ ...query, type: "series", season: 1, isEpisode: true, episode }),
    ),
  );
  assert.equal(count, 5);
  await Promise.all(Array.from({ length: 250 }, (_, i) => lookup({ title: String(i) })));
  assert.equal(max, 4);
  assert.equal(count, 45);
});

test("a stalled lookup expires, aborts work and ignores a late success", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let release,
    signal,
    now = 0,
    calls = 0;
  const lookup = createLookup(
    async (url, options) => {
      if (++calls === 1) {
        signal = options.signal;
        return new Promise((done) => {
          release = done;
        });
      }
      return url.includes("imdbID") ? Response.json(film) : ok();
    },
    () => now,
  );
  const first = lookup(query);
  assert.equal(first, lookup(query));
  now = 18000;
  t.mock.timers.tick(18000);
  const result = await Promise.race([first, new Promise((resolve) => setImmediate(resolve))]);
  assert.ok(result, "Lookup still pending after the deadline");
  assert.equal(result.kind, "error");
  assert.equal(result.timedOut, true);
  assert.ok(signal.aborted);
  release(ok());
  await new Promise((done) => setImmediate(done));
  assert.equal(calls, 1);
  assert.equal(await lookup(query), result);
  now += 10001;
  assert.equal((await lookup(query)).kind, "matched");
  assert.equal(calls, 3);
});
