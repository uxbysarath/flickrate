const test = require("node:test");
const assert = require("node:assert/strict");
const { resolve } = require("../extension/matching.js");
const dune1984 = {
  Title: "Dune",
  Year: "1984",
  Type: "movie",
  imdbID: "tt0087182",
  Runtime: "137 min",
  Response: "True",
};
const dune2021 = {
  Title: "Dune",
  Year: "2021",
  Type: "movie",
  imdbID: "tt1160419",
  Runtime: "155 min",
  Response: "True",
  imdbRating: "8.0",
};
const sequel = {
  Title: "Dune: Part Two",
  Year: "2024",
  Type: "movie",
  imdbID: "tt15239678",
  Runtime: "166 min",
  Response: "True",
};
const series = {
  Title: "The Office",
  Year: "2005–2013",
  Type: "series",
  imdbID: "tt0386676",
  Response: "True",
};
const britishOffice = {
  Title: "The Office",
  Year: "2001–2003",
  Type: "series",
  imdbID: "tt0290978",
  Response: "True",
};
const episode = {
  Title: "Pilot",
  Type: "episode",
  imdbID: "tt0664512",
  seriesID: series.imdbID,
  Season: "1",
  Episode: "1",
  Response: "True",
};
const search = (items, total = items.length) => ({
  Response: "True",
  Search: items,
  totalResults: String(total),
});
const missing = { Response: "False", Error: "Movie not found!" };
function fixture(items, details = items) {
  const calls = [];
  const request = async (q) => {
    calls.push(q);
    return q.search ? search(items) : details.find((d) => d.imdbID === q.imdbID) || missing;
  };
  return { request, calls };
}
test("year and type prevent incorrect remake even if provider returns it first", async () => {
  const { request, calls } = fixture([dune1984, sequel, dune2021]);
  const result = await resolve(request, { title: "Dune", type: "movie", year: "2021" });
  assert.equal(result.data.imdbID, dune2021.imdbID);
  assert.equal(calls[0].year, "2021");
  assert.deepEqual(calls[1], { imdbID: dune2021.imdbID });
});
test("no year and two exact title matches is ambiguous", async () => {
  const { request, calls } = fixture([dune1984, dune2021]);
  assert.equal((await resolve(request, { title: "Dune", type: "movie" })).kind, "unverified");
  assert.equal(calls.length, 1);
});
test("runtime can disambiguate movie remakes if both runtimes known", async () => {
  const { request } = fixture([dune1984, dune2021]);
  assert.equal(
    (await resolve(request, { title: "Dune", type: "movie", runtime: 155 })).data.imdbID,
    dune2021.imdbID,
  );
});
test("unknown runtime in one of multiple matches cannot prove uniqueness", async () => {
  const { request } = fixture([{ ...dune1984, Runtime: "N/A" }, dune2021]);
  assert.equal(
    (await resolve(request, { title: "Dune", type: "movie", runtime: 155 })).kind,
    "unverified",
  );
});
test("sequel and punctuation never treated as original title", async () => {
  const { request } = fixture([sequel]);
  assert.equal((await resolve(request, { title: "Dune", type: "movie" })).kind, "unavailable");
});
test("search pagination checks later exact matches", async () => {
  const calls = [];
  const request = async (q) => {
    calls.push(q);
    return q.search
      ? q.page === 1
        ? search(
            Array.from({ length: 10 }, (_, i) => ({ ...sequel, imdbID: "tt100000" + i })),
            11,
          )
        : search([dune2021], 11)
      : dune2021;
  };
  assert.equal(
    (await resolve(request, { title: "Dune", type: "movie", year: "2021" })).data.imdbID,
    dune2021.imdbID,
  );
  assert.equal(calls.filter((q) => q.search).length, 2);
});
test("bounded search refuses when remaining pages can contain duplicates", async () => {
  assert.equal(
    (await resolve(async () => search([dune2021], 93), { title: "Dune", type: "movie" })).kind,
    "unverified",
  );
});
test("missing new release does not fall back to an older film", async () => {
  const { request } = fixture([dune1984, dune2021]);
  assert.equal(
    (await resolve(request, { title: "Dune", year: "2026", type: "movie" })).kind,
    "unavailable",
  );
});
test("series search returns verified detailed object, not a Search list", async () => {
  const { request } = fixture([britishOffice, series]);
  assert.equal(
    (await resolve(request, { title: "The Office", type: "series", year: "2005" })).data.imdbID,
    series.imdbID,
  );
});
test("episode matches parent IMDb ID and exact season and episode", async () => {
  const calls = [];
  const request = async (q) => {
    calls.push(q);
    return q.search ? search([series, britishOffice]) : q.Episode ? episode : series;
  };
  assert.equal(
    (
      await resolve(request, {
        title: "The Office",
        year: "2005",
        type: "series",
        isEpisode: true,
        season: 1,
        episode: 1,
      })
    ).data.imdbID,
    episode.imdbID,
  );
  assert.deepEqual(calls.at(-1), { imdbID: series.imdbID, Season: 1, Episode: 1 });
});
test("wrong episode identity is unverified", async () => {
  const request = async (q) =>
    q.search
      ? search([series])
      : q.Episode
        ? { ...episode, seriesID: britishOffice.imdbID }
        : series;
  assert.equal(
    (await resolve(request, { title: "The Office", isEpisode: true, season: 1, episode: 1 })).kind,
    "unverified",
  );
});
test("unknown episode number never substitutes series rating", async () => {
  const { request, calls } = fixture([series]);
  assert.equal(
    (await resolve(request, { title: "The Office", isEpisode: true, season: 1 })).kind,
    "unverified",
  );
  assert.equal(calls.length, 0);
});
test("failed API distinct from missing title", async () => {
  assert.equal(
    (
      await resolve(
        async () => {
          throw new Error("503");
        },
        { title: "Dune" },
      )
    ).kind,
    "error",
  );
  assert.equal((await resolve(async () => missing, { title: "Dune" })).kind, "unavailable");
});
test("verified detail must retain IMDb ID, exact title, year and type", async () => {
  const request = async (q) => (q.search ? search([dune2021]) : dune1984);
  assert.equal(
    (await resolve(request, { title: "Dune", year: "2021", type: "movie" })).kind,
    "unverified",
  );
});
test("incomplete, unstable or repeated pages never establish uniqueness", async () => {
  const first = [
    dune2021,
    ...Array.from({ length: 9 }, (_, i) => ({ ...sequel, imdbID: "tt200000" + i })),
  ];
  for (const pages of [
    [search([dune2021], 2)],
    [search(first, 11), search([sequel], 12)],
    [search(first, 20), search(first, 20)],
    [search(first, 11), search([], 11)],
  ]) {
    const result = await resolve(async (q) => (q.search ? pages[q.page - 1] : dune2021), {
      title: "Dune",
    });
    assert.equal(result.kind, "unverified");
  }
});
test("details must agree with hit even without page year or type", async () => {
  for (const change of [
    { Year: "1984" },
    { Type: "series" },
    { Title: "Dune!" },
    { imdbID: sequel.imdbID },
  ]) {
    const request = async (q) => (q.search ? search([dune2021]) : { ...dune2021, ...change });
    assert.equal((await resolve(request, { title: "Dune" })).kind, "unverified");
  }
});
test("deduplicate by ID but refuse conflicting duplicates and same-year namesakes", async () => {
  const { request, calls } = fixture([dune2021, dune2021]);
  assert.equal((await resolve(request, { title: "Dune" })).kind, "matched");
  assert.equal(calls.length, 2);
  for (const other of [
    { ...dune2021, imdbID: "tt9999999" },
    { ...dune2021, Year: "1984" },
  ]) {
    const f = fixture([dune2021, other]);
    assert.equal((await resolve(f.request, { title: "Dune", year: "2021" })).kind, "unverified");
  }
});
test("non-English punctuation and exact new release preserved", async () => {
  const title = "¿Qué pasó? 東京: 未来!";
  const { request, calls } = fixture([{ ...dune2021, Title: title, Year: "2026" }]);
  assert.equal((await resolve(request, { title, year: 2026 })).kind, "matched");
  assert.equal(calls[0].search, title);
  assert.equal((await resolve(request, { title: title.slice(0, -1) })).kind, "unavailable");
});
test("bound candidates before details", async () => {
  const { request, calls } = fixture(
    Array.from({ length: 7 }, (_, i) => ({ ...dune2021, imdbID: "tt100000" + i })),
  );
  assert.equal((await resolve(request, { title: "Dune", runtime: 155 })).kind, "unverified");
  assert.equal(calls.length, 1);
});
test("reject wrong episode name, type, ID, season, number and search envelopes", async () => {
  const query = {
    title: series.Title,
    isEpisode: true,
    season: 1,
    episode: 1,
    episodeName: "Pilot",
  };
  for (const change of [
    { Title: "Finale" },
    { Type: "movie" },
    { imdbID: series.imdbID },
    { imdbID: "bad" },
    { Season: "2" },
    { Episode: "2" },
    { Search: [episode] },
  ]) {
    const request = async (q) =>
      q.search ? search([series]) : q.Episode ? { ...episode, ...change } : series;
    assert.equal((await resolve(request, query)).kind, "unverified");
  }
});
test("absent season makes no requests, explicit specials are allowed", async () => {
  const { request, calls } = fixture([series]);
  const query = { title: series.Title, isEpisode: true, episode: 1 };
  assert.equal((await resolve(request, query)).kind, "unverified");
  assert.equal(calls.length, 0);
  const specials = async (q) =>
    q.search ? search([series]) : q.Episode ? { ...episode, Season: "0" } : series;
  assert.equal((await resolve(specials, { ...query, season: 0 })).kind, "matched");
});
test("too many upstream matches is uncertainty, not a temporary outage", async () => {
  const request = async () => ({ Response: "False", Error: "Too many results." });
  assert.equal((await resolve(request, { title: "Dune" })).kind, "unverified");
});
