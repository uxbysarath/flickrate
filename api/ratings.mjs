const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "no-store",
};

function OPTIONS() {
  return new Response(null, { status: 204, headers });
}

const aliases = new Map(
  Object.entries({
    imdbID: "i",
    i: "i",
    title: "t",
    t: "t",
    search: "s",
    s: "s",
    year: "y",
    y: "y",
    type: "type",
    page: "page",
    Season: "Season",
    season: "Season",
    Episode: "Episode",
    episode: "Episode",
  }),
);

function parseQuery(input) {
  const params = new URLSearchParams();
  for (const [name, raw] of input) {
    const field = aliases.get(name);
    const value = raw.trim();
    if (!field || !value || params.has(field) || value.length > 300 || /[\p{Cc}]/u.test(raw))
      return null;
    params.set(field, value);
  }
  const has = (field) => params.has(field);
  if (["i", "s", "t"].filter(has).length !== 1) return null;
  if (has("i") && !/^tt\d{7,10}$/.test(params.get("i"))) return null;
  if (has("y") && !/^[12]\d{3}$/.test(params.get("y"))) return null;
  if (has("type") && !/^(movie|series|episode)$/.test(params.get("type"))) return null;
  if (has("page") && (!has("s") || !/^(?:[1-9]\d?|100)$/.test(params.get("page")))) return null;
  if (has("Episode") && (!has("Season") || !/^[1-9]\d{0,3}$/.test(params.get("Episode"))))
    return null;
  if (
    has("Season") &&
    (has("s") || params.get("type") === "movie" || !/^(0|[1-9]\d{0,2})$/.test(params.get("Season")))
  )
    return null;
  return params;
}

function failure(status, message) {
  return Response.json({ Response: "False", Error: message }, { status, headers });
}

async function GET(request) {
  const params = parseQuery(new URL(request.url).searchParams);
  if (!params) return failure(400, "Invalid ratings query");
  const key = process.env.OMDB_KEY;
  if (!key) return failure(503, "Ratings unavailable");

  params.set("apikey", key);
  const unavailable = () => failure(502, "Ratings unavailable");
  const limited = () => failure(429, "Request limit reached");
  try {
    const res = await fetch(`https://www.omdbapi.com/?${params}`, {
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
      redirect: "error",
    });
    if (res.status === 429) return limited();
    if (!res.ok) return unavailable();
    const data = await res.json();
    if (data?.Response === "False" && typeof data.Error === "string") {
      if (/limit reached/i.test(data.Error)) return limited();
      if (/^(?:Movie|Series|Episode|Season) not found!?$/i.test(data.Error))
        return failure(200, "Movie not found!");
      if (/^Too many results[.!]?$/i.test(data.Error)) return failure(200, "Too many results.");
      return unavailable();
    }
    if (data?.Response !== "True") return unavailable();
    if (params.has("s")) {
      if (!Array.isArray(data.Search) || !/^\d+$/.test(data.totalResults)) return unavailable();
    } else if (params.has("Season") && !params.has("Episode")) {
      if (!Array.isArray(data.Episodes)) return unavailable();
    } else if (!/^tt\d{7,10}$/.test(data.imdbID) || typeof data.Title !== "string") {
      return unavailable();
    }
    // Don't relay upstream diagnostics or an echoed credential.
    if (JSON.stringify(data).includes(key)) return unavailable();
    return Response.json(data, { headers });
  } catch {
    return unavailable();
  }
}

// Keep one Web entry point so all methods, including HEAD, use the same dispatch.
export default {
  async fetch(request) {
    switch (request.method) {
      case "GET":
        return GET(request);
      case "OPTIONS":
        return OPTIONS();
      case "HEAD": {
        // Next previously derived HEAD from GET and omitted the response body.
        const response = await GET(request);
        return new Response(null, { status: response.status, headers: response.headers });
      }
      default:
        return new Response(null, { status: 405 });
    }
  },
};
