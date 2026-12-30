// Accuracy-first OMDb matching. No arbitrary first-result fallback.
(function (root) {
  "use strict";
  const ID = /^tt\d{7,10}$/;
  const validId = (value) => typeof value === "string" && ID.test(value);
  const MAX_PAGES = 3;
  const MAX_CANDIDATES = 6;
  const titleKey = (title) =>
    String(title || "")
      .normalize("NFKC")
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/[‐‑‒–—]/g, "-")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  const yearOf = (year) =>
    String(year || "").match(/^\s*([12]\d{3})(?:\s*[-–—]\s*(?:\d{4})?)?\s*$/)?.[1] || "";
  const runtimeOf = (runtime) => Number(String(runtime || "").match(/^(\d+)\s*min/i)?.[1] || 0);
  const responseOK = (data) => data?.Response === "True";
  const absent = (data) =>
    data?.Response === "False" &&
    /not found|no results|incorrect imdb id/i.test(String(data.Error || ""));
  const outcome = (kind, data = null) => ({ kind, data });
  function matches(item, query) {
    return (
      item &&
      validId(item.imdbID) &&
      titleKey(item.Title) === titleKey(query.title) &&
      ["movie", "series"].includes(item.Type) &&
      (!query.type || item.Type === query.type) &&
      (!query.year || yearOf(item.Year) === query.year)
    );
  }
  function withinRuntime(data, requested) {
    const actual = runtimeOf(data.Runtime);
    return actual && Math.abs(actual - requested) <= Math.max(5, requested * 0.08);
  }

  async function resolveTitle(request, raw) {
    const query = {
      title: String(raw.title || "").trim(),
      year: yearOf(raw.year),
      type: ["movie", "series"].includes(raw.type) ? raw.type : "",
      runtime: Number(raw.runtime) || 0,
    };
    if (!query.title) return outcome("unavailable");
    if (raw.year && !query.year) return outcome("unverified");
    const candidates = new Map();
    const seen = new Map();
    let total;
    let pages = 1;
    for (let page = 1; page <= pages; page++) {
      const data = await request({
        search: query.title,
        ...(query.type ? { type: query.type } : {}),
        ...(query.year ? { year: query.year } : {}),
        page,
      });
      if (data?.Response === "False" && /^Too many results/i.test(data.Error))
        return outcome("unverified");
      if (absent(data)) return page === 1 ? outcome("unavailable") : outcome("unverified");
      if (!responseOK(data) || !Array.isArray(data.Search)) return outcome("error");
      if (!/^\d+$/.test(data.totalResults)) return outcome("error");
      if (page === 1) {
        total = Number(data.totalResults);
        pages = Math.ceil(total / 10);
      }
      // A partial page or changed result count cannot establish uniqueness.
      const expected = Math.min(10, total - (page - 1) * 10);
      if (
        pages > MAX_PAGES ||
        total !== Number(data.totalResults) ||
        data.Search.length !== expected
      )
        return outcome("unverified");
      let newIds = 0;
      for (const item of data.Search) {
        if (
          !validId(item?.imdbID) ||
          typeof item.Title !== "string" ||
          !item.Title.trim() ||
          !item.Type ||
          !yearOf(item.Year)
        )
          return outcome("unverified");
        const identity = JSON.stringify([titleKey(item.Title), yearOf(item.Year), item.Type]);
        if (seen.has(item.imdbID)) {
          if (seen.get(item.imdbID) !== identity) return outcome("unverified");
          continue;
        }
        newIds++;
        seen.set(item.imdbID, identity);
        if (matches(item, query)) candidates.set(item.imdbID, item);
      }
      if (page > 1 && !newIds) return outcome("unverified");
    }
    if (!candidates.size) return outcome("unavailable");
    if (candidates.size > MAX_CANDIDATES || (candidates.size > 1 && !query.runtime))
      return outcome("unverified");
    const verified = [];
    for (const [id, hit] of candidates) {
      const data = await request({ imdbID: id });
      if (!responseOK(data)) {
        if (absent(data)) {
          if (candidates.size > 1) return outcome("unverified");
          continue;
        }
        return outcome("error");
      }
      if (
        data.imdbID !== id ||
        !matches(data, query) ||
        data.Type !== hit.Type ||
        yearOf(data.Year) !== yearOf(hit.Year) ||
        data.Search
      )
        return outcome("unverified");
      // Runtime is useful for movies but is not a trustworthy series identifier.
      if (
        query.runtime &&
        data.Type === "movie" &&
        runtimeOf(data.Runtime) &&
        !withinRuntime(data, query.runtime)
      )
        continue;
      if (candidates.size > 1 && (data.Type !== "movie" || !runtimeOf(data.Runtime)))
        return outcome("unverified");
      verified.push(data);
    }
    return verified.length === 1 ? outcome("matched", verified[0]) : outcome("unverified");
  }

  async function resolve(request, raw, lookupParent) {
    try {
      if (!raw.isEpisode) return await resolveTitle(request, raw);
      if (!/^(0|[1-9]\d{0,2})$/.test(raw.season) || !/^[1-9]\d{0,3}$/.test(raw.episode))
        return outcome("unverified");
      const season = Number(raw.season),
        episode = Number(raw.episode);
      const series = { title: raw.title, year: raw.year, type: "series" };
      const parent = await (lookupParent ? lookupParent(series) : resolveTitle(request, series));
      if (parent.kind !== "matched") return parent;
      const data = await request({ imdbID: parent.data.imdbID, Season: season, Episode: episode });
      if (absent(data)) return outcome("unavailable");
      if (!responseOK(data)) return outcome("error");
      if (
        !validId(data.imdbID) ||
        data.imdbID === parent.data.imdbID ||
        data.Type !== "episode" ||
        data.Search ||
        typeof data.Title !== "string" ||
        !data.Title.trim() ||
        data.seriesID !== parent.data.imdbID ||
        String(data.Season) !== String(season) ||
        String(data.Episode) !== String(episode) ||
        (raw.episodeName && titleKey(data.Title) !== titleKey(raw.episodeName))
      )
        return outcome("unverified");
      return outcome("matched", data);
    } catch (error) {
      if (error?.name === "TimeoutError") return { kind: "error", timedOut: true };
      return outcome("error");
    }
  }
  const api = { resolve, titleKey, yearOf, runtimeOf, validId };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.FlickRateMatcher = api;
})(globalThis);
