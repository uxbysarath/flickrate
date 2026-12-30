const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM, VirtualConsole } = require("jsdom");
const fs = require("node:fs");
const path = require("node:path");
const read = (file) => fs.readFileSync(path.resolve(__dirname, "..", "extension", file), "utf8");
const netflix =
  '<div class="mini-modal"><img class="previewModal--boxart" alt="Dune"><b class="duration">2h 35m</b><b class="year">2021</b><div class="previewModal--metadatAndControls-container"></div></div>';
const prime =
  '<div data-testid="standard-mini-details"><div data-testid="title-art"><img alt="Dune"></div><span data-testid="release-year">2021</span><span data-testid="runtime">155 min</span></div>';
const movie = {
  Title: "Dune",
  Year: "2021",
  Type: "movie",
  Runtime: "155 min",
  imdbID: "tt1160419",
  Response: "True",
  imdbRating: "8.0",
};
const search = (item) => ({ Response: "True", Search: [item], totalResults: "1" });
const tick = () => new Promise((done) => setTimeout(done, 20));

async function page(t, html, reply, site = "netflix") {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e) => errors.push(e));
  virtualConsole.on("error", (e) => errors.push(e));
  const { window: w } = new JSDOM(html, {
    url: "https://www." + site + ".com/browse",
    runScripts: "outside-only",
    virtualConsole,
  });
  t.after(() => {
    w.close();
    assert.deepEqual(errors, []);
  });
  w.requestAnimationFrame = (fn) => w.setTimeout(fn, 0);
  const calls = [];
  w.fetch = async (url) => {
    const params = Object.fromEntries(new URL(url).searchParams);
    calls.push(params);
    return Response.json(await reply(params));
  };
  const script = JSON.parse(read("manifest.json")).content_scripts[0];
  const style = w.document.createElement("style");
  style.textContent = read(script.css[0]);
  w.document.head.append(style);
  for (const file of script.js) w.eval(read(file));
  await tick();
  return { w, d: w.document, calls };
}

test("missing score keeps original logo, verified scores and accessible search anchor", async (t) => {
  const data = {
    ...movie,
    imdbRating: "N/A",
    Metascore: "74",
    Ratings: [{ Source: "Rotten Tomatoes", Value: "83%" }],
  };
  const { w, d, calls } = await page(t, netflix, (p) => (p.search ? search(movie) : data));
  assert.deepEqual(calls[0], { search: "Dune", type: "movie", year: "2021", page: "1" });
  const link = d.querySelector(".imdb-link");
  assert.equal(link.href, "https://www.imdb.com/find/?q=Dune+2021");
  assert.equal(link.target, "_blank");
  assert.equal(link.rel, "noopener noreferrer");
  assert.equal(link.querySelector("svg").getAttribute("width"), "40");
  assert.match(link.textContent, /Search ↗/);
  assert.equal(w.getComputedStyle(link).whiteSpace, "nowrap");
  assert.equal(link.getAttribute("aria-label"), link.title);
  assert.match(link.title, /No IMDb rating/);
  link.focus();
  assert.equal(d.activeElement, link);
  assert.match(link.parentElement.textContent, /83%.*74/s);
  assert.equal(d.querySelectorAll(".flick-rate-ratings").length, 1);
});
test("temporary failure explains retry, same-node reopen recovers", async (t) => {
  let offline = true;
  const { w, d } = await page(
    t,
    prime,
    (p) => {
      if (offline) throw Error();
      return p.search ? search(movie) : movie;
    },
    "primevideo",
  );
  assert.match(d.querySelector("a").title, /temporarily/);
  offline = false;
  w.Date.now = () => Date.now() + 11000;
  d.body.firstChild.dispatchEvent(new w.Event("pointerover", { bubbles: true }));
  await tick();
  assert.equal(d.querySelector("a").href, "https://www.imdb.com/title/tt1160419/");
  assert.equal(d.querySelectorAll(".flick-rate-ratings").length, 1);
});
test("no match is unverified, preserves encoded punctuation", async (t) => {
  const { d } = await page(
    t,
    prime.replace("Dune", "A &amp; B: ¿Qué?"),
    () => ({ Response: "False", Error: "Movie not found!" }),
    "primevideo",
  );
  const link = d.querySelector("a");
  assert.match(link.title, /Could not verify/);
  assert.equal(new URL(link.href).searchParams.get("q"), "A & B: ¿Qué? 2021");
});
test("reject invalid ratings, including embedded markup", async (t) => {
  const data = {
    ...movie,
    imdbRating: "0.0",
    Metascore: "101",
    Ratings: [{ Source: "Rotten Tomatoes", Value: "<img>" }],
  };
  const { d } = await page(t, prime, (p) => (p.search ? search(movie) : data), "primevideo");
  assert.equal(d.querySelectorAll(".flick-rating").length, 1);
  assert.ok(d.querySelector(".flick-rate-search"));
  assert.equal(d.querySelector(".flick-rate-ratings img"), null);
});

for (const [site, html] of [
  ["netflix", netflix],
  ["primevideo", prime],
]) {
  test(
    site + " nested insert, delayed reply, recycled card, replacement, route and removal",
    async (t) => {
      let release;
      const pending = new Promise((resolve) => {
        release = resolve;
      });
      const second = { ...movie, Title: "Other!", imdbID: "tt2222222" };
      const { w, d, calls } = await page(
        t,
        "<main></main>",
        (p) => (p.search === "Dune" ? pending : p.search ? search(second) : second),
        site,
      );
      d.querySelector("main").innerHTML = "<section>" + html + "</section>";
      await tick();
      assert.equal(calls.length, 1);
      const img = d.querySelector("img");
      img.alt = "Other!";
      await tick();
      const check = () => {
        assert.equal(d.querySelectorAll(".flick-rate-ratings").length, 1);
        assert.equal(d.querySelector(".imdb-link").href, "https://www.imdb.com/title/tt2222222/");
      };
      check();
      release(search(movie));
      await tick();
      check();
      d.querySelector(".flick-rate-ratings").remove();
      await tick();
      check();
      w.history.pushState({}, "", "/new-route");
      w.dispatchEvent(new w.PopStateEvent("popstate"));
      await tick();
      check();
      img.alt = "";
      await tick();
      assert.equal(d.querySelectorAll(".flick-rate-ratings").length, 0);
    },
  );
}
const show = {
  ...movie,
  Title: "The Office",
  Year: "2005–2013",
  Type: "series",
  imdbID: "tt0386676",
};
const pilot = {
  Title: "Pilot",
  Type: "episode",
  imdbID: "tt0664512",
  seriesID: show.imdbID,
  Season: "1",
  Episode: "1",
  Response: "True",
  imdbRating: "7.0",
};
const netflixEpisode = `<div role="dialog"><div class="storyArt"><img alt="The Office"></div>
<span class="year">2005</span><div class="episodeSelector-dropdown"><button>Season 1</button></div>
<section><div class="titleCardList--container episode-item"><span class="titleCard-title_index">1</span>
<div><span class="titleCard-title_text">Pilot</span><span class="titleCard-duration">23m</span></div></div></section></div>`;
const primeEpisode = `<div data-testid="detailpage-main"><h1>The Office</h1><span data-testid="release-year">2005</span>
<ul><li data-testid="episode-list-item"><div data-automation-id="ep-title-episode-1">S1 E1 - Pilot</div>
<div data-testid="episode-metadata"></div></li></ul></div>`;

test("Prime numbered headings keep distinct Search links without guessing a season", async (t) => {
  const html = `<main data-testid="detailpage-main"><h1>Raakh</h1>
    <button>Resume Episode 8</button><span role="img" aria-label="Released 2026">2026</span>
    <article data-testid="episode-list-item">
      <h3 data-automation-id="ep-title-episode-1">1. Gumshuda</h3>
      <div data-testid="episode-metadata">41min Jun 10, 2026</div>
    </article>
    <article data-testid="episode-list-item">
      <h3>8. Hum Yahin Hain</h3><div data-testid="episode-metadata"></div>
    </article>
    <section data-testid="standard-mini-details"><img alt="Released 1989"></section>
  </main>`;
  const { d, calls } = await page(t, html, () => show, "primevideo");
  const queries = () =>
    [...d.querySelectorAll("a.flick-rate-search")].map((a) =>
      new URL(a.href).searchParams.get("q"),
    );
  assert.deepEqual(queries(), ["Raakh 2026 Gumshuda", "Raakh 2026 Hum Yahin Hain"]);
  d.querySelector("h3").textContent = "2. Jaanwar";
  await tick();
  assert.deepEqual(queries(), ["Raakh 2026 Jaanwar", "Raakh 2026 Hum Yahin Hain"]);
  d.querySelector('[role="img"]').remove();
  await tick();
  assert.deepEqual(queries(), ["Raakh Jaanwar", "Raakh Hum Yahin Hain"]);
  assert.equal(calls.length, 0);
});

for (const [site, html] of [
  ["netflix", netflixEpisode],
  ["primevideo", primeEpisode],
]) {
  test(
    site + " episode verifies parent, exact numbers and name, including recycled episodes",
    async (t) => {
      const { d, calls } = await page(
        t,
        html,
        (p) => (p.search ? search(show) : p.Episode ? pilot : show),
        site,
      );
      assert.deepEqual(calls[0], { search: "The Office", type: "series", year: "2005", page: "1" });
      assert.deepEqual(calls[2], { imdbID: show.imdbID, Season: "1", Episode: "1" });
      assert.equal(d.querySelector(".imdb-link").href, "https://www.imdb.com/title/tt0664512/");
      const name = d.querySelector(".titleCard-title_text,[data-automation-id]");
      name.firstChild.data = name.textContent.replace("Pilot", "Finale");
      await tick();
      assert.equal(d.querySelectorAll(".flick-rate-ratings").length, 1);
      assert.match(d.querySelector(".imdb-link").title, /Could not verify.*Finale/);
    },
  );
  test(site + " no invented season or episode", async (t) => {
    const { d, calls } = await page(
      t,
      html.replace("Season 1", "Season").replace("S1 E1", "E1"),
      () => show,
      site,
    );
    assert.equal(calls.length, 0);
    assert.ok(d.querySelector(".flick-rate-search"));
  });
}
test("Netflix series duration and Prime series descriptor do not imply movie runtime", async (t) => {
  for (const [site, html] of [
    ["netflix", netflix.replace("2h 35m", "3 Seasons")],
    ["primevideo", prime.replace('data-testid="runtime"', 'data-testid="seasons-descriptor"')],
  ]) {
    const { calls } = await page(t, html, () => search(show), site);
    assert.equal(calls[0].type, "series");
  }
});
test("hidden and cloned cards have no stale rows or duplicate SVG IDs", async (t) => {
  const { d } = await page(t, prime, (p) => (p.search ? search(movie) : movie), "primevideo");
  const card = d.body.firstChild;
  d.body.append(card.cloneNode(true));
  await tick();
  assert.equal(d.querySelectorAll(".imdb-link").length, 2);
  const ids = [...d.querySelectorAll("svg [id]")].map((el) => el.id);
  assert.equal(new Set(ids).size, ids.length);
  card.hidden = true;
  await tick();
  assert.equal(card.querySelector(".imdb-link"), null);
  card.hidden = false;
  await tick();
  assert.equal(d.querySelectorAll(".imdb-link").length, 2);
});

// Regression: an expired negative entry must not remove an anchor between
// mousedown, focus and click, or take keyboard focus away from it.
for (const [site, html] of [
  ["netflix", netflix],
  ["primevideo", prime],
]) {
  test(site + " keeps the focused Search anchor connected through an expired lookup", async (t) => {
    const { w, d, calls } = await page(
      t,
      html,
      () => ({ Response: "False", Error: "Movie not found!" }),
      site,
    );
    const link = d.querySelector("a.flick-rate-search");
    w.Date.now = () => Date.now() + 61000;
    link.focus();
    assert.ok(link.isConnected);
    assert.equal(d.activeElement, link);
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(d.activeElement, link);
    assert.equal(d.querySelector("a.flick-rate-search"), link);
    link.blur();
    d.body.firstChild.dispatchEvent(new w.Event("pointerover", { bubbles: true }));
    await tick();
    assert.equal(calls.length, 2);
  });
  test(
    site + " host capture cannot cancel Search and lookalike site links remain untouched",
    async (t) => {
      const { w, d } = await page(
        t,
        html,
        () => ({ Response: "False", Error: "Movie not found!" }),
        site,
      );
      const link = d.querySelector("a.flick-rate-search");
      const other = link.cloneNode(true);
      d.body.append(other);
      const hostEvents = [];
      for (const type of ["click", "auxclick", "keydown", "mousedown", "pointerdown"]) {
        d.addEventListener(
          type,
          (e) => {
            hostEvents.push(e.type);
            e.preventDefault();
          },
          true,
        );
      }
      const mouse = (type, button = 0, props = {}) =>
        new w.MouseEvent(type, { bubbles: true, cancelable: true, button, ...props });
      const keyboard = (key) =>
        new w.KeyboardEvent("keydown", { bubbles: true, cancelable: true, key });
      for (const e of [
        mouse("pointerdown"),
        mouse("mousedown"),
        keyboard("Enter"),
        mouse("click"),
        mouse("click", 0, { metaKey: true }),
        mouse("auxclick", 1),
        mouse("contextmenu", 2),
      ]) {
        assert.equal(link.querySelector("svg").dispatchEvent(e), true, e.type);
      }
      assert.deepEqual(hostEvents, []);
      assert.equal(link.dispatchEvent(keyboard("Tab")), false);
      assert.equal(link.dispatchEvent(keyboard("Escape")), false);
      assert.equal(other.dispatchEvent(mouse("click")), false);
      // jsdom's selector engine also listens for keys. Compare against a page
      // with no extension so any extra read by FlickRate fails this assertion.
      function keyReads(view) {
        const input = view.document.body.appendChild(view.document.createElement("input"));
        const typing = new view.KeyboardEvent("keydown", { bubbles: true, cancelable: true });
        let reads = 0;
        Object.defineProperty(typing, "key", {
          get() {
            reads++;
            return "a";
          },
        });
        assert.equal(input.dispatchEvent(typing), view !== w);
        return reads;
      }
      const control = new JSDOM("", { runScripts: "outside-only" }).window;
      t.after(() => control.close());
      const baseline = keyReads(control);
      assert.equal(keyReads(w), baseline, "Never inspect a key typed outside a FlickRate link");
      assert.deepEqual(hostEvents, ["keydown", "keydown", "click", "keydown"]);
    },
  );
}

const raakhFilm = {
  ...movie,
  Title: "Raakh",
  Type: "movie",
  Year: "1989",
  imdbID: "tt0290820",
  imdbRating: "7.1",
};
const raakhShow = {
  ...show,
  Title: "Raakh",
  Year: "2026–",
  imdbID: "tt35870921",
  imdbRating: "8.0",
};
const raakhCard = prime
  .replace("Dune", "Raakh")
  .replace("2021", "2026")
  .replace(
    '<span data-testid="runtime">155 min</span>',
    '<button aria-label="Resume Episode 8">Resume</button>',
  );
test("Prime Resume Episode 8 requests the series and never links to the namesake film", async (t) => {
  const { d, calls } = await page(
    t,
    raakhCard,
    (p) =>
      p.search
        ? { ...search(raakhFilm), Search: [raakhFilm, raakhShow], totalResults: "2" }
        : raakhShow,
    "primevideo",
  );
  assert.deepEqual(calls, [
    { search: "Raakh", year: "2026", type: "series", page: "1" },
    { imdbID: raakhShow.imdbID },
  ]);
  assert.equal(d.querySelectorAll(".imdb-link").length, 1);
  assert.equal(d.querySelector(".imdb-link").href, "https://www.imdb.com/title/tt35870921/");
  assert.doesNotMatch(d.body.textContent, /7\.1/);
});
test("Prime series controls override an episode runtime and reject a conflicting detail ID", async (t) => {
  const html = raakhCard.replace(
    '<button aria-label="Resume Episode 8">Resume</button>',
    '<button>Resume Episode 8</button><span data-testid="runtime">48 min</span>',
  );
  const { d, calls } = await page(
    t,
    html,
    (p) => (p.search ? search(raakhShow) : raakhFilm),
    "primevideo",
  );
  assert.equal(calls[0].type, "series");
  assert.equal(calls.at(-1).imdbID, raakhShow.imdbID);
  assert.equal(d.querySelector(".imdb-link").href, "https://www.imdb.com/find/?q=Raakh+2026");
  assert.equal(d.querySelectorAll(".imdb-link").length, 1);
});
test("Prime series without a release year cannot be confirmed by a movie or an undated guess", async (t) => {
  const html = raakhCard.replace("2026", "");
  const { d } = await page(
    t,
    html,
    (p) => (p.search ? search(raakhFilm) : raakhFilm),
    "primevideo",
  );
  assert.equal(d.querySelector(".imdb-link").href, "https://www.imdb.com/find/?q=Raakh");
  assert.equal(d.querySelectorAll(".imdb-link").length, 1);
});
test("cloned preview row and a late old score never create two IMDb targets on one card", async (t) => {
  const { d } = await page(
    t,
    raakhCard,
    () => ({ Response: "False", Error: "Movie not found!" }),
    "primevideo",
  );
  const card = d.body.firstChild;
  const row = card.querySelector(".flick-rate-ratings");
  const original = row.querySelector("a");
  const stale = d.createElement("div");
  stale.className = "flick-rate-ratings";
  stale.innerHTML = '<a class="imdb-link" href="https://www.imdb.com/title/tt0290820/">7.1</a>';
  card.append(row.cloneNode(true), stale);
  await tick();
  assert.equal(card.querySelectorAll(".imdb-link").length, 1);
  assert.equal(card.querySelector("a.imdb-link"), original);
  assert.equal(original.href, "https://www.imdb.com/find/?q=Raakh+2026");
  assert.doesNotMatch(card.textContent, /7\.1/);
});

test("Prime changing only the resume label invalidates a recycled movie row", async (t) => {
  const html = raakhCard
    .replace("Resume Episode 8", "Watch now")
    .replace("</button>", '</button><span data-testid="runtime">2 h</span>');
  const film = { ...raakhFilm, Year: "2026", Runtime: "120 min" };
  const { d, calls } = await page(
    t,
    html,
    (p) =>
      p.search
        ? search(p.type === "movie" ? film : raakhShow)
        : p.imdbID === film.imdbID
          ? film
          : raakhShow,
    "primevideo",
  );
  assert.equal(d.querySelector(".imdb-link").href, "https://www.imdb.com/title/tt0290820/");
  d.querySelector("button").setAttribute("aria-label", "Resume Episode 8");
  await tick();
  assert.equal(calls.at(-2).type, "series");
  assert.equal(d.querySelectorAll(".imdb-link").length, 1);
  assert.equal(d.querySelector(".imdb-link").href, "https://www.imdb.com/title/tt35870921/");
});

const detail = `<div class="previewModal--container detail-modal" role="dialog">
  <div class="storyArt"><img alt="Dune"></div>
  <div class="controls"><button>Play</button><button>Add</button><button>Rate</button></div>
  <div class="previewModal--detailsMetadata-left">
    <div class="videoMetadata--container"><span class="year">2021</span>
      <span class="duration">2h 35m</span><span>PG-13</span></div>
    <p class="preview-modal-synopsis">Description</p>
  </div>
  <div class="previewModal--detailsMetadata-right"><p>Cast</p></div>
</div>`;

test("Netflix details insert one row between metadata and description and preserve hover", async (t) => {
  const { d, calls } = await page(t, netflix + detail, (p) => (p.search ? search(movie) : movie));
  const modal = d.querySelector('[role="dialog"]');
  const row = modal.querySelector(".flick-rate-ratings");
  assert.ok(row);
  assert.equal(row.previousElementSibling, modal.querySelector(".videoMetadata--container"));
  assert.equal(row.nextElementSibling, modal.querySelector(".preview-modal-synopsis"));
  assert.equal(row.querySelector("a").href, "https://www.imdb.com/title/tt1160419/");
  assert.equal(modal.querySelectorAll(".imdb-link").length, 1);
  assert.equal(modal.querySelector(".controls .imdb-link"), null);
  assert.equal(
    d.querySelectorAll(".mini-modal .previewModal--metadatAndControls-container a.imdb-link")
      .length,
    1,
  );
  assert.equal(calls.length, 2, "hover and details share a verified lookup");
});

test("Netflix details wait for a synopsis and clean up after hide, reuse or removal", async (t) => {
  const synopsis = '<p class="preview-modal-synopsis">Description</p>';
  const { w, d, calls } = await page(t, detail.replace(synopsis, ""), (p) =>
    p.search === "Different"
      ? { Response: "False", Error: "Movie not found!" }
      : p.search
        ? search(movie)
        : movie,
  );
  const modal = d.querySelector('[role="dialog"]');
  const column = modal.querySelector(".previewModal--detailsMetadata-left");
  assert.equal(calls.length, 0);
  column.insertAdjacentHTML("beforeend", synopsis);
  await tick();
  assert.equal(column.querySelectorAll(".imdb-link").length, 1);
  modal.setAttribute("aria-hidden", "true");
  await tick();
  assert.equal(column.querySelectorAll(".imdb-link").length, 0);
  modal.querySelector("img").alt = "Different";
  modal.querySelector(".controls").remove();
  w.history.pushState({}, "", "/browse?jbv=2");
  modal.removeAttribute("aria-hidden");
  await tick();
  assert.equal(column.querySelectorAll(".imdb-link").length, 1);
  assert.equal(column.querySelector("a").href, "https://www.imdb.com/find/?q=Different+2021");
  column.querySelector("p").remove();
  await tick();
  assert.equal(column.querySelectorAll(".imdb-link").length, 0);
});

test("Netflix details keep one working link across a cloned description column", async (t) => {
  const { d, calls } = await page(t, detail, () => ({
    Response: "False",
    Error: "Movie not found!",
  }));
  const modal = d.querySelector('[role="dialog"]');
  const original = modal.querySelector(".previewModal--detailsMetadata-left");
  const link = original.querySelector("a");
  link.focus();
  const replacement = original.cloneNode(true);
  original.after(replacement);
  await tick();
  assert.equal(modal.querySelectorAll(".imdb-link").length, 1);
  assert.equal(d.activeElement, link);
  original.hidden = true;
  await tick();
  assert.equal(modal.querySelectorAll(".imdb-link").length, 1);
  assert.equal(replacement.querySelector("a").href, "https://www.imdb.com/find/?q=Dune+2021");
  assert.equal(calls.length, 1);
});

for (const [surface, html, site] of [
  ["Netflix hover", netflix, "netflix"],
  ["Netflix details", detail, "netflix"],
  ["Prime preview", prime, "primevideo"],
]) {
  test(surface + " uses one noninteractive loading slot and reuses the logo", async (t) => {
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    const { d, calls } = await page(t, html, (p) => (p.search ? pending : movie), site);
    const row = d.querySelector(".flick-rate-ratings");
    const logo = row.querySelector("svg");
    assert.ok(logo);
    assert.equal(row.getAttribute("aria-busy"), "true");
    assert.equal(row.querySelector("a,button,[tabindex]"), null);
    assert.equal(row.textContent.trim(), "");
    assert.match(row.querySelector('[role="status"]').getAttribute("aria-label"), /Loading IMDb/);
    row.parentElement.append(row.cloneNode(true));
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(d.querySelectorAll(".flick-rate-ratings").length, 1);
    release(
      surface === "Prime preview"
        ? { Response: "False", Error: "Movie not found!" }
        : search(movie),
    );
    await tick();
    assert.equal(row.querySelector("a svg"), logo);
    assert.equal(row.hasAttribute("aria-busy"), false);
    assert.equal(d.querySelectorAll(".flick-rate-loading").length, 0);
    assert.match(row.querySelector("a").textContent, site === "primevideo" ? /Search/ : /8\.0/);
  });
}

test("timeout, lookup error and missing title have distinct accessible reasons", async (t) => {
  for (const [reply, reason] of [
    [
      () => {
        throw new DOMException("timed out", "TimeoutError");
      },
      /timed out/,
    ],
    [
      () => {
        throw Error("offline");
      },
      /temporarily unavailable/,
    ],
    [() => ({ Response: "False", Error: "Movie not found!" }), /Could not verify/],
  ]) {
    const { d } = await page(t, netflix, reply);
    const link = d.querySelector(".flick-rate-search");
    assert.match(link.getAttribute("aria-label"), reason);
    assert.equal(link.title, link.getAttribute("aria-label"));
    assert.equal(link.href, "https://www.imdb.com/find/?q=Dune+2021");
    assert.equal(d.querySelectorAll(".flick-rate-loading").length, 0);
  }
});
