import test from "node:test";
import assert from "node:assert/strict";
import ratings from "../api/ratings.mjs";
import createLookup from "../extension/ratings.js";

const movie = {
  Response: "True",
  Title: "A & B?",
  Year: "2026",
  Type: "movie",
  imdbID: "tt1160419",
};
const show = {
  Response: "True",
  Title: "The Office",
  Year: "2005–2013",
  Type: "series",
  imdbID: "tt0386676",
};
const episode = {
  Response: "True",
  Title: "Pilot",
  Type: "episode",
  imdbID: "tt0664512",
  seriesID: show.imdbID,
  Season: "1",
  Episode: "1",
  imdbRating: "7.1",
};

function setup(t, upstream) {
  process.env.OMDB_KEY = "dummy-integration-only";
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const params = Object.fromEntries(new URL(url).searchParams);
    requests.push(params);
    return Response.json(upstream(params));
  });
  const lookup = createLookup(
    (url) => ratings.fetch(new Request(url)),
    Date.now,
    async () => {},
  );
  return { lookup, requests };
}

test("client to route preserves punctuation and year, returns verified missing rating", async (t) => {
  const { lookup, requests } = setup(t, (p) =>
    p.s ? { Response: "True", Search: [movie], totalResults: "1" } : movie,
  );
  const query = { title: movie.Title, year: "2026", type: "movie", runtime: 104 };
  const result = await lookup(query);
  await lookup(query);
  assert.equal(result.kind, "matched");
  assert.equal(result.data.imdbRating, undefined);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], {
    s: movie.Title,
    y: "2026",
    type: "movie",
    page: "1",
    apikey: "dummy-integration-only",
  });
  assert.equal(requests[1].i, movie.imdbID);
});

test("series and episode through the route check names locally and reuse parent", async (t) => {
  const { lookup, requests } = setup(t, (p) =>
    p.s ? { Response: "True", Search: [show], totalResults: "1" } : p.Episode ? episode : show,
  );
  const query = { title: show.Title, year: "2005", type: "series" };
  assert.equal((await lookup(query)).data.imdbID, show.imdbID);
  const detail = { ...query, isEpisode: true, season: 1, episode: 1, episodeName: "Pilot" };
  assert.equal((await lookup(detail)).data.imdbID, episode.imdbID);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[2], {
    i: show.imdbID,
    Season: "1",
    Episode: "1",
    apikey: "dummy-integration-only",
  });
  assert.equal((await lookup({ ...detail, episodeName: "Wrong" })).kind, "unverified");
});

test("malformed upstream success yields temporary failure after one retry", async (t) => {
  const { lookup, requests } = setup(t, () => ({ Response: "True" }));
  assert.equal((await lookup({ title: "Unknown" })).kind, "error");
  assert.equal(requests.length, 2);
});
