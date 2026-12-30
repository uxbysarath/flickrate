(function (root) {
  "use strict";
  const matcher = typeof module === "undefined" ? root.FlickRateMatcher : require("./matching.js");
  const endpoint = "https://flickrate-alpha.vercel.app/api/ratings?";
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  function createLookup(send = fetch, now = () => Date.now(), pause = wait) {
    const cache = new Map();
    const queue = [];
    let active = 0;
    let blockedUntil = 0;

    async function request(params, deadline) {
      if (active < 4) active++;
      else await new Promise((ready) => queue.push(ready));
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          deadline.throwIfAborted();
          if (now() < blockedUntil) throw Error("Backoff");
          const res = await send(endpoint + new URLSearchParams(params), {
            signal: AbortSignal.any([deadline, AbortSignal.timeout(8000)]),
            credentials: "omit",
            referrerPolicy: "no-referrer",
            cache: "no-store",
          });
          if (res.status === 429) {
            blockedUntil = now() + 60000;
            throw Error("Rate limited");
          }
          if (res.ok) return await res.json();
          if (attempt || res.status < 500) throw Error("Lookup failed");
          await pause(400);
        }
      } finally {
        if (queue.length) queue.shift()();
        else active--;
      }
    }

    function lookup(query) {
      const { title, year, type, runtime, isEpisode, season, episode, episodeName } = query;
      const key = JSON.stringify([
        title,
        year || "",
        type || "",
        runtime || 0,
        !!isEpisode,
        season,
        episode,
        episodeName,
      ]);
      const time = now();
      for (const [id, entry] of cache) {
        if (entry.expires <= time) cache.delete(id);
      }
      if (cache.has(key)) return cache.get(key).promise;
      if (cache.size >= 200) {
        for (const [id, entry] of cache) {
          if (entry.expires !== Infinity) {
            cache.delete(id);
            break;
          }
        }
      }
      // Limit queued work as well as settled values, including episode lists.
      const pending = Array.from(cache.values()).filter((e) => e.expires === Infinity).length;
      if (pending >= 40 || time < blockedUntil) {
        return Promise.resolve({ kind: "error", expires: Math.max(time + 10000, blockedUntil) });
      }
      const entry = { expires: Infinity };
      cache.set(key, entry);
      // Bound queue time and all pages, retries and details together. A
      // timed-out entry can expire even if an upstream promise never settles.
      const controller = new AbortController();
      let timer;
      const deadline = new Promise((resolve) => {
        timer = setTimeout(() => {
          resolve({ kind: "error", timedOut: true });
          controller.abort();
        }, 18000);
      });
      const resultPromise = matcher.resolve(
        (params) => request(params, controller.signal),
        query,
        lookup,
      );
      entry.promise = Promise.race([resultPromise, deadline]).then((result) => {
        clearTimeout(timer);
        const ttl = result.kind === "matched" ? 1800000 : result.kind === "error" ? 10000 : 60000;
        entry.expires = now() + ttl;
        return { ...result, expires: entry.expires };
      });
      return entry.promise;
    }
    return lookup;
  }

  if (typeof module !== "undefined") module.exports = createLookup;
  else root.FlickRateLookup = createLookup();
})(globalThis);
