// Run with Playwright Chromium or set FLICKRATE_BRAVE_PATH to a Brave executable.
// All site, API and destination responses are fixtures. Always use a fresh profile.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");
const { mkdtempSync, copyFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");

const source = resolve(__dirname, "..", "extension");
const manifest = require(join(source, "manifest.json"));
const staging = mkdtempSync(join(tmpdir(), "flickrate-activation-"));
const title = "A & B: ¿Qué?";
const searchUrl = "https://www.imdb.com/find/?q=A+%26+B%3A+%C2%BFQu%C3%A9%3F+2026";
const details = {
  Response: "True",
  Title: title,
  Year: "2026",
  Type: "movie",
  imdbID: "tt1234567",
  imdbRating: "8.2",
};
const fixtures = {
  netflix: `<a href="/title/1" class="mini-modal"><img class="previewModal--boxart" alt="${title}">
    <span class="year">2026</span><span class="duration">2h</span>
    <div class="previewModal--metadatAndControls-container"></div></a>`,
  primevideo: `<article data-testid="standard-mini-details">
    <div data-testid="title-art">${title}</div><span data-testid="release-year">2026</span>
    <span data-testid="runtime">2h</span></article>`,
};
const episodes = {
  netflix: `<section role="dialog"><div class="storyArt"><img alt="${title}"></div>
    <span class="year">2026</span><div class="episodeSelector-dropdown"><button>Season 2</button></div>
    <div class="titleCardList--container episode-item" style="position:relative">
      <span class="titleCard-title_index">3</span>
      <div><span class="titleCard-title_text">One &amp; Two</span><span class="titleCard-duration">40m</span></div>
    </div></section>`,
  primevideo: `<section data-testid="detailpage-main"><h1>${title}</h1>
    <span data-testid="release-year">2026</span><article data-testid="episode-list-item">
      <div data-automation-id="ep-title-episode-3">S2 E3 - One &amp; Two</div>
      <div data-testid="episode-metadata"></div></article></section>`,
};
const numberedEpisode = `<main data-testid="detailpage-main"><h1>Raakh</h1>
  <span role="img" aria-label="Released 2026">2026</span>
  <article data-testid="episode-list-item">
    <h3>8. Hum Yahin Hain</h3><div data-testid="episode-metadata"></div>
  </article></main>`;
const netflixDetail = `<section role="dialog" class="previewModal--container detail-modal"
    style="width:min(92%,800px);margin:auto;font-family:Arial,sans-serif">
    <img class="playerModel--player__storyArt" alt="${title}">
    <div id="controls"><button>Play</button><button>Add</button><button>Rate</button></div>
    <div class="previewModal--detailsMetadata-left">
      <div id="metadata"><span class="year">2026</span> • <span class="duration">2h</span> • TV-14</div>
      <p class="preview-modal-synopsis">Description of the film.</p>
    </div>
  </section>`;
let context;
const pageErrors = [];

before(async () => {
  for (const file of [
    "manifest.json",
    ...(manifest.background ? [manifest.background.service_worker] : []),
    ...manifest.content_scripts.flatMap((s) => [...s.js, ...s.css]),
    ...Object.values(manifest.icons),
  ]) {
    copyFileSync(join(source, file), join(staging, file));
  }
  const brave = process.env.FLICKRATE_BRAVE_PATH;
  context = await chromium.launchPersistentContext("", {
    ...(brave ? { executablePath: brave } : { channel: "chromium" }),
    headless: true,
    ignoreDefaultArgs: ["--disable-popup-blocking"],
    args: [
      `--disable-extensions-except=${staging}`,
      `--load-extension=${staging}`,
      "--host-resolver-rules=MAP * ~NOTFOUND",
    ],
  });
  context.on("weberror", (error) => pageErrors.push(error.error().message));
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const site = Object.keys(fixtures).find((s) => url.hostname === "www." + s + ".com");
    if (site && url.pathname === "/browse") {
      let card = fixtures[site];
      if (url.searchParams.has("detail")) card = netflixDetail;
      else if (url.searchParams.has("panel"))
        card = card
          .replace('<a href="/title/1"', '<div role="link" tabindex="0"')
          .replace("</a>", "</div>");
      else if (url.search === "?numbered") card = numberedEpisode;
      else if (url.search === "?episode") card = episodes[site];
      else if (url.search === "?raakh") {
        card = fixtures.primevideo
          .replace(title, "Raakh")
          .replace("2h", "43 min")
          .replace("</article>", "<button>Resume Episode 8</button></article>");
      }
      // Simulate an outer title link or delegated preview handler that owns
      // activation during capture. It would otherwise swallow the inner click.
      return route.fulfill({
        contentType: "text/html",
        headers: url.searchParams.has("blocked")
          ? { "Content-Security-Policy": "sandbox allow-scripts allow-same-origin" }
          : {},
        body: `<!doctype html>
        <html><head><meta charset="utf-8"><script>
          const cardActions = [];
          function intercept(e) {
            if (!e.target.closest?.("#preview") || (e.type.startsWith("key") && e.key !== "Enter")) return;
            cardActions.push(e.type);
            if (e.target.id !== "cardAction" && (e.type === "click" || e.type === "keydown")) e.preventDefault();
          }
          if (!["?expired", "?card"].includes(location.search)) for (const type of ["pointerdown","mousedown","pointerup","mouseup","keydown","keyup","click"]) {
            ${site === "netflix" ? "document" : "window"}.addEventListener(type,intercept,true);
          }
          document.addEventListener("contextmenu", e => {
            document.body.dataset.menu = String(!e.defaultPrevented && !!e.target.closest("a[href]"));
          });
        </script></head><body>
          <button id="before">Before</button>
          <div id="preview">${card}<a id="cardAction" href="#details">More info</a></div>
        </body></html>`,
      });
    }
    if (url.origin === "https://flickrate-alpha.vercel.app") {
      if (route.request().frame().url().endsWith("?expired")) return route.abort();
      if (route.request().frame().url().endsWith("?raakh")) {
        const series = {
          ...details,
          Title: "Raakh",
          Year: "2026–",
          Type: "series",
          imdbID: "tt35870921",
        };
        const film = {
          ...details,
          Title: "Raakh",
          Year: "1989",
          Type: "movie",
          imdbID: "tt0290820",
          imdbRating: "7.1",
        };
        return route.fulfill({
          headers: { "access-control-allow-origin": "*" },
          json: url.searchParams.has("search")
            ? { Response: "True", Search: [film, series], totalResults: "2" }
            : url.searchParams.get("imdbID") === series.imdbID
              ? series
              : film,
        });
      }
      const params = new URL(route.request().frame().url()).searchParams;
      const rated = params.has("rated") || params.has("missing");
      const result = params.has("detail")
        ? {
            ...details,
            imdbRating: params.has("missing") ? "N/A" : details.imdbRating,
            Ratings: [{ Source: "Rotten Tomatoes", Value: "100%" }],
            Metascore: "100",
          }
        : details;
      return route.fulfill({
        headers: { "access-control-allow-origin": "*" },
        json: !rated
          ? { Response: "False", Error: "Movie not found!" }
          : url.searchParams.has("search")
            ? { Response: "True", Search: [details], totalResults: "1" }
            : result,
      });
    }
    if (url.origin === "https://www.imdb.com")
      return route.fulfill({ contentType: "text/html", body: "<title>IMDb fixture</title>" });
    return route.abort();
  });
});
after(async () => {
  try {
    await context?.close();
    assert.deepEqual(pageErrors, [], "Uncaught browser errors");
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
});

async function trackTabs(t) {
  const page = await context.newPage();
  const opened = [];
  const record = (tab) => opened.push(tab);
  context.on("page", record);
  t.after(async () => {
    context.off("page", record);
    await Promise.all([page, ...opened].map((tab) => tab.close()));
  });
  return { page, opened };
}

// A real browser sandbox denies page popups even during a trusted click.
// A page-world stub would not affect an isolated extension content script.
for (const [surface, query] of [
  ["linked hover", ""],
  ["delegated hover", "&panel"],
  ["details", "&detail"],
]) {
  test("Netflix blocked popups on " + surface, async (t) => {
    const { page, opened } = await trackTabs(t);
    const url = "https://www.netflix.com/browse?blocked" + query;
    await page.goto(url);
    const badge = page.locator(".flick-rate-search");
    await badge.waitFor({ timeout: 3500 });
    assert.equal(await badge.getAttribute("href"), searchUrl);
    const box = await badge.boundingBox();
    const x = box.x + box.width - 10;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    assert.equal(opened.length, 0);
    await page.mouse.up();
    const tab = opened[0] || (await context.waitForEvent("page", { timeout: 2400 }));
    await tab.waitForURL(searchUrl, { timeout: 3000 });
    assert.ok(await tab.evaluate(() => !window.opener && !document.referrer));
    assert.equal(page.url(), url);
    assert.deepEqual(await page.evaluate(() => cardActions), []);
    await tab.close();
    await badge.click({ button: "right" });
    assert.equal(await page.locator("body").getAttribute("data-menu"), "true");
    assert.equal(opened.length, 1);
  });
}

// Simulate a listener that canceled the anchor before FlickRate got the event.
function cancelLinkEarly(type = "click") {
  window.addEventListener(
    type,
    (event) => {
      // A captured mouse release can target a container around the badge.
      const hit =
        event.detail && type === "click"
          ? document.elementFromPoint(event.clientX, event.clientY)
          : event.target;
      if (!hit?.closest("a.imdb-link")) return;
      if (type === "keydown" && event.key !== "Enter") return;
      event.preventDefault();
      document.body.dataset.canceled = String(event.defaultPrevented);
    },
    true,
  );
}

for (const site of Object.keys(fixtures)) {
  for (const action of [
    "click",
    "Enter",
    "episode click",
    "episode Enter",
    ...(site === "primevideo" ? ["numbered click", "numbered Enter"] : []),
    "logo",
    "score",
    "context menu",
    "middle click",
    "modified click",
    "replaced anchor",
    "replaced row",
    ...(site === "netflix"
      ? [
          "already canceled pointerdown click",
          "already canceled mousedown click",
          "already canceled click",
          "already canceled Enter",
          "already canceled keydown Enter",
        ]
      : []),
  ]) {
    test(site + " " + action, async (t) => {
      const { page, opened } = await trackTabs(t);
      const rated = action === "score";
      const episode = action.startsWith("episode");
      const numbered = action.startsWith("numbered");
      const query = rated ? "?rated" : episode ? "?episode" : numbered ? "?numbered" : "";
      const url = "https://www." + site + ".com/browse" + query;
      if (action.startsWith("already canceled")) {
        const type = action.match(/pointerdown|mousedown|keydown/)?.[0] || "click";
        await page.addInitScript(cancelLinkEarly, type);
      }
      await page.goto(url);
      const link = page.locator("a.imdb-link");
      await link.waitFor({ timeout: 3500 });
      if (action.startsWith("replaced")) {
        await link.hover();
        await link.evaluate(async (a, replaceRow) => {
          const original = replaceRow ? a.parentElement : a;
          original.replaceWith(original.cloneNode(true));
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        }, action === "replaced row");
      }
      assert.equal(await link.count(), 1);
      assert.equal(await link.evaluate((a) => getComputedStyle(a).whiteSpace), "nowrap");
      assert.equal(await link.evaluate((a) => a.getBoundingClientRect().height), 20);
      const expected = rated
        ? "https://www.imdb.com/title/tt1234567/"
        : numbered
          ? "https://www.imdb.com/find/?q=Raakh+2026+Hum+Yahin+Hain"
          : searchUrl + (episode ? "+One+%26+Two" : "");
      assert.equal(await link.getAttribute("href"), expected);
      if (action === "context menu") {
        await link.click({ button: "right" });
        assert.equal(await page.locator("body").getAttribute("data-menu"), "true");
        assert.equal(opened.length, 0);
        return;
      }
      if (action.endsWith("Enter")) {
        await page.locator("#before").focus();
        // Netflix has a wrapping title link or the season picker before the badge.
        if (site === "netflix") await page.keyboard.press("Tab");
        await page.keyboard.press("Tab");
        assert.ok(await link.evaluate((node) => node === document.activeElement));
        assert.equal(await link.evaluate((node) => getComputedStyle(node).outlineStyle), "solid");
        await page.keyboard.press("Enter");
      } else if (action === "middle click") {
        await link.click({ button: "middle" });
      } else if (action === "modified click") {
        await link.click({ modifiers: ["ControlOrMeta"] });
      } else if (action === "logo") {
        await link.locator("svg").click();
      } else {
        const rect = await link.boundingBox();
        await link.click({ position: { x: rect.width - 10, y: rect.height / 2 } });
      }
      const intercepted = await page.evaluate(() => cardActions);
      if (action.startsWith("already canceled")) {
        assert.equal(await page.locator("body").getAttribute("data-canceled"), "true");
      }
      if (!opened.length && intercepted.includes("click")) {
        assert.fail(
          "Site captured " + intercepted.join(", ") + " and canceled navigation. No tab opened.",
        );
      }
      const tab = opened[0] || (await context.waitForEvent("page", { timeout: 2500 }));
      // Chromium can defer a background tab's navigation until it is selected.
      await tab.bringToFront();
      await tab.waitForURL(expected, { timeout: 5000 });
      assert.equal(await tab.title(), "IMDb fixture");
      assert.equal(await tab.evaluate(() => window.opener === null), true);
      assert.equal(await tab.evaluate(() => document.referrer), "");
      assert.equal(page.url(), url);
      assert.deepEqual(intercepted, []);
      assert.equal(opened.length, 1);
      await tab.close();
      await page.locator("#cardAction").click();
      await page.waitForURL(url + "#details", { timeout: 2500 });
      assert.equal(await page.evaluate(() => cardActions.filter((s) => s === "click").length), 1);
      assert.equal(opened.length, 1);
    });
  }
}

test("Netflix card capture owns its controls and empty space but never the IMDb badge", async (t) => {
  const { page, opened } = await trackTabs(t);
  const url = "https://www.netflix.com/browse?card";
  await page.goto(url);
  // Exercise a real enclosing title anchor with its own listeners, independent
  // of the document-level interception on the other fixture pages.
  await page.evaluate(() => {
    const card = document.querySelector("a.mini-modal");
    const controls = card.querySelector(".previewModal--metadatAndControls-container");
    controls.insertAdjacentHTML("beforeend", '<button id="play">Play</button>');
    for (const type of ["pointerdown", "mousedown", "keydown", "click"]) {
      card.addEventListener(
        type,
        (event) => {
          if (type === "keydown" && event.key !== "Enter") return;
          cardActions.push([type, event.target.id || "card"]);
          if (type === "click") {
            event.preventDefault();
            event.stopImmediatePropagation();
          }
        },
        true,
      );
    }
  });
  const link = page.locator(".mini-modal a.flick-rate-search");
  await link.waitFor({ timeout: 3500 });
  for (const action of ["click", "Enter"]) {
    const [tab] = await Promise.all([
      context.waitForEvent("page", { timeout: 3000 }),
      action === "click" ? link.click() : link.press("Enter"),
    ]);
    await tab.waitForURL(searchUrl, { timeout: 3000 });
    await tab.close();
    assert.equal(page.url(), url);
    assert.deepEqual(await page.evaluate(() => cardActions), []);
  }
  await link.click({ button: "right" });
  assert.equal(await page.locator("body").getAttribute("data-menu"), "true");
  assert.deepEqual(await page.evaluate(() => cardActions), []);
  await page.locator("#play").click();
  await page.locator(".flick-rate-ratings").click({ position: { x: 190, y: 10 } });
  assert.deepEqual(await page.evaluate(() => cardActions.filter(([type]) => type === "click")), [
    ["click", "play"],
    ["click", "card"],
  ]);
  assert.equal(opened.length, 2);
});

// A valid href is not sufficient. Split the press from the release so focus
// updates and pressed-state hit testing can run before the browser clicks.
for (const [surface, query] of [
  ["linked preview", ""],
  ["delegated preview", "?panel"],
  ["detail", "?detail&unverified"],
]) {
  for (const [obstacle, intercepted = []] of [
    ["focus rebuild"],
    ["pressed overlay"],
    ["swallowed click", ["click"]],
    ["stopped click", ["click"]],
    ["swallowed pointerup", ["pointerup"]],
    ["swallowed pointerup and click", ["pointerup", "click"]],
    ["swallowed pointerup and mouseup", ["pointerup", "mouseup"]],
    ["hover exit"],
  ]) {
    test("Netflix physical press " + surface + " with " + obstacle, async (t) => {
      const { page, opened } = await trackTabs(t);
      if (intercepted.length) {
        await page.addInitScript(
          ({ types, cancel }) => {
            const seen = [];
            for (const type of types) {
              window.addEventListener(
                type,
                (event) => {
                  if (!event.target.closest?.("#preview")) return;
                  if (cancel) event.preventDefault();
                  event.stopImmediatePropagation();
                  seen.push(event.type);
                  document.body.dataset.early = seen.join(",");
                },
                true,
              );
            }
          },
          { types: intercepted, cancel: obstacle !== "stopped click" },
        );
      }
      const url = "https://www.netflix.com/browse" + query;
      await page.goto(url);
      const link = page.locator("a.flick-rate-search");
      await link.waitFor({ timeout: 3500 });
      assert.equal(await link.getAttribute("href"), searchUrl);
      if (obstacle === "focus rebuild") {
        await page.locator("#preview").evaluate((card) => {
          card.addEventListener(
            "focusin",
            (event) => {
              const anchor = event.target.closest("a.imdb-link");
              if (anchor) anchor.replaceWith(anchor.cloneNode(true));
            },
            true,
          );
        });
      }
      if (obstacle === "pressed overlay") {
        await page.addStyleTag({
          content:
            "#preview{position:relative} #preview:active::after{content:'';position:absolute;inset:0}",
        });
      }
      if (obstacle === "hover exit") {
        await page.locator(".mini-modal, .detail-modal").evaluate((card) => {
          card.addEventListener("pointerleave", () => card.remove());
          card.addEventListener("mouseleave", () => card.remove());
        });
      }
      const original = await link.elementHandle();
      const box = await original.boundingBox();
      const point = { x: box.x + box.width - 10, y: box.y + box.height / 2 };
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      const down = await original.evaluate(
        (a, { x, y }) => ({
          connected: a.isConnected,
          hit: a.contains(document.elementFromPoint(x, y)),
        }),
        point,
      );
      assert.equal(opened.length, 0, "Must not open a tab on press");
      await page.mouse.up();
      const tab =
        opened[0] || (await context.waitForEvent("page", { timeout: 3500 }).catch(() => null));
      const received = await page.evaluate(() => cardActions);
      assert.ok(tab, JSON.stringify({ down, received }));
      await tab.waitForURL(searchUrl, { timeout: 3000 });
      assert.equal(await tab.evaluate(() => window.opener === null && !document.referrer), true);
      assert.equal(page.url(), url);
      assert.equal(await link.count(), 1, "The card must stay open during a badge press");
      if (intercepted.length) {
        assert.equal(await page.locator("body").getAttribute("data-early"), intercepted.join(","));
      }
      assert.deepEqual(received, []);
      assert.equal(opened.length, 1);
      if (obstacle === "hover exit") {
        await tab.close();
        await page.locator("#before").hover();
        assert.equal(await link.count(), 0, "A real mouse exit must reach the card");
      }
    });
  }
}

// The reported event path contains two .mini-modal ancestors separated by
// the Netflix title link. Only the outer one may have the title artwork.
for (const change of ["slot", "inner artwork", "recycled title"]) {
  test("Netflix nested hover Search with " + change, async (t) => {
    const { page, opened } = await trackTabs(t);
    const url = "https://www.netflix.com/browse?blocked";
    await page.goto(url);
    await page.locator("#preview").evaluate((root, change) => {
      const host = root.querySelector("a");
      const outer = document.createElement("div");
      outer.className = "mini-modal";
      root.before(outer);
      if (change !== "inner artwork") outer.append(host.querySelector("img"));
      outer.append(root);
      const inner = document.createElement("div");
      inner.className = "mini-modal";
      inner.append(...host.children);
      host.className = "";
      const section = document.createElement("section");
      host.append(section);
      section.append(inner);
    }, change);
    const search = page.locator(".mini-modal .mini-modal a.flick-rate-search");
    await search.waitFor({ timeout: 3500 });
    const original = await search.elementHandle();
    const box = await original.boundingBox();
    const x = box.x + box.width - 9;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 1, y);
    await page.evaluate(async (change) => {
      const slot = document.querySelector(".previewModal--metadatAndControls-container");
      if (change === "recycled title") document.querySelector("img").alt = "Other film";
      slot.replaceWith(slot.cloneNode(false));
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    }, change);
    await search.waitFor({ timeout: 3500 });
    assert.equal(await search.count(), 1);
    const retained = await original.evaluate((link) => link.isConnected);
    assert.equal(opened.length, 0);
    await page.mouse.up();
    if (change !== "recycled title") {
      const tab = opened[0] || (await context.waitForEvent("page", { timeout: 4000 }));
      await tab.waitForURL(searchUrl, { timeout: 4000 });
      await tab.close();
    }
    await page.locator("#cardAction").click();
    await page.waitForURL(url + "#details", { timeout: 2500 });
    assert.equal(retained, change !== "recycled title");
    assert.equal(opened.length, change === "recycled title" ? 0 : 1);
  });
}

// trace-1: the parent retains capture while the pressed anchor disappears.
// Wait for a real extension render, not just a DOM copy of the old anchor.
for (const [change, opens] of [
  ["same row rebuilt", true],
  ["same preview rebuilt without click", true],
  ["different title", false],
  ["different year", false],
  ["edited destination", false],
  ["outside capture", false],
]) {
  test("Netflix hover redraw with " + change, async (t) => {
    const { page, opened } = await trackTabs(t);
    const url = "https://www.netflix.com/browse?blocked";
    if (change.includes("without click")) {
      await page.addInitScript(() => {
        window.addEventListener(
          "click",
          (event) => {
            event.preventDefault();
            event.stopImmediatePropagation();
          },
          { capture: true, once: true },
        );
      });
    }
    await page.goto(url);
    const search = page.locator("a.flick-rate-search");
    await search.waitFor({ timeout: 3500 });
    const original = await search.elementHandle();
    const box = await original.boundingBox();
    const x = box.x + box.width - 10;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 1, y);
    await original.evaluate((link, change) => {
      const card = link.closest(".mini-modal");
      if (change === "same row rebuilt") return link.parentElement.remove();
      const next = card.cloneNode(true);
      next.querySelector(".flick-rate-ratings").remove();
      if (change === "different title") next.querySelector("img").alt = "Other film";
      if (change === "different year") next.querySelector(".year").textContent = "2025";
      if (change === "outside capture") {
        const sibling = document.createElement("div");
        card.parentElement.before(sibling);
        sibling.append(next);
        card.remove();
      } else card.replaceWith(next);
    }, change);
    await search.waitFor({ timeout: 3500 });
    if (change === "edited destination")
      await search.evaluate((link) => (link.href = "https://www.imdb.com/find/?q=edited"));
    assert.equal(await original.evaluate((link) => link.isConnected), false);
    assert.equal(
      await search.evaluate((a, [x, y]) => a.contains(document.elementFromPoint(x, y)), [x + 1, y]),
      true,
    );
    assert.equal(opened.length, 0);
    await page.mouse.up();
    if (opens) {
      const tab = opened[0] || (await context.waitForEvent("page", { timeout: 2500 }));
      await tab.waitForURL(searchUrl, { timeout: 2500 });
    }
    await page.waitForTimeout(100);
    assert.equal(opened.length, opens ? 1 : 0);
    assert.equal(page.url(), url);
    assert.deepEqual(await page.evaluate(() => cardActions), []);
  });
}

for (const change of [
  "release outside",
  "drag back",
  "late modifier",
  "changed URL",
  "replaced link",
  "changed title",
  "covered link",
]) {
  test("Netflix abandons interrupted press on " + change, async (t) => {
    const { page, opened } = await trackTabs(t);
    if (change === "changed title" || change === "replaced link") {
      // A recycled card can change before the next mutation scan.
      await page.addInitScript((change) => {
        window.addEventListener(
          "pointerup",
          () => {
            if (change === "replaced link") {
              const link = document.querySelector("a.flick-rate-search");
              return link.replaceWith(link.cloneNode(true));
            }
            document.querySelector(".previewModal--boxart").alt = "Different film";
          },
          { capture: true, once: true },
        );
      }, change);
    }
    const url = "https://www.netflix.com/browse";
    await page.goto(url);
    const link = page.locator("a.flick-rate-search");
    await link.waitFor({ timeout: 3500 });
    const box = await link.boundingBox();
    const x = box.x + box.width - 10;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    if (change === "release outside" || change === "drag back") {
      await page.mouse.move(x + 80, y);
      if (change === "drag back") await page.mouse.move(x, y);
    }
    if (change === "late modifier") await page.keyboard.down("Shift");
    if (change === "changed URL")
      await link.evaluate((a) => (a.href = "https://www.imdb.com/title/tt9999999/"));
    if (change === "covered link") await link.evaluate((a) => (a.style.pointerEvents = "none"));
    await page.mouse.up();
    if (change === "late modifier") await page.keyboard.up("Shift");
    assert.equal(page.url(), url);
    assert.deepEqual(await page.evaluate(() => cardActions), []);
    await page.locator("#cardAction").click();
    await page.waitForURL(url + "#details", { timeout: 2500 });
    assert.equal(opened.length, 0, "A canceled press must not open IMDb");
  });
}

test("Netflix activates Search after early loss of pointer capture", async (t) => {
  const { page, opened } = await trackTabs(t);
  const url = "https://www.netflix.com/browse";
  await page.goto(url);
  const link = page.locator("a.flick-rate-search");
  await link.waitFor({ timeout: 3500 });
  await page.evaluate(() => {
    window.addEventListener(
      "gotpointercapture",
      (event) => {
        event.target.releasePointerCapture(event.pointerId);
      },
      { capture: true, once: true },
    );
    window.addEventListener(
      "lostpointercapture",
      () => {
        document.body.dataset.lost = "true";
      },
      { capture: true, once: true },
    );
  });
  const box = await link.boundingBox();
  const x = box.x + box.width - 10;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 2, y, { steps: 2 });
  assert.equal(await page.locator("body").getAttribute("data-lost"), "true");
  assert.equal(opened.length, 0);
  await page.mouse.up();
  const tab = opened[0] || (await context.waitForEvent("page", { timeout: 2500 }));
  await tab.waitForURL(searchUrl, { timeout: 2500 });
  assert.equal(page.url(), url);
  assert.deepEqual(await page.evaluate(() => cardActions), []);
  assert.equal(opened.length, 1);
});

test("Netflix detail press has to start on Search and leaves the keyboard and menu usable", async (t) => {
  const { page, opened } = await trackTabs(t);
  const url = "https://www.netflix.com/browse?detail&missing";
  await page.goto(url);
  const link = page.locator("a.flick-rate-search");
  await link.waitFor({ timeout: 3500 });
  const box = await link.boundingBox();
  const right = box.x + box.width;
  const y = box.y + box.height / 2;
  await page.mouse.move(right + 2, y);
  await page.mouse.down();
  await page.mouse.move(right - 2, y);
  await page.mouse.up();
  assert.equal(opened.length, 0);
  assert.equal(await page.evaluate(() => cardActions.includes("pointerdown")), true);
  await page.evaluate(() => {
    cardActions.length = 0;
  });
  // A couple of pixels of drift inside the badge should still open exactly once.
  await page.mouse.move(right - 12, y);
  await page.mouse.down();
  await page.mouse.move(right - 10, y);
  await page.mouse.up();
  const tab = opened[0] || (await context.waitForEvent("page", { timeout: 2500 }));
  await tab.waitForURL(searchUrl, { timeout: 2500 });
  await tab.close();
  await link.click({ button: "right" });
  assert.equal(await page.locator("body").getAttribute("data-menu"), "true");
  assert.equal(opened.length, 1);
  await page.locator("#controls button").last().focus();
  await page.keyboard.press("Tab");
  assert.equal(await link.evaluate((a) => document.activeElement === a), true);
  const [keyboardTab] = await Promise.all([
    context.waitForEvent("page", { timeout: 2500 }),
    page.keyboard.press("Enter"),
  ]);
  await keyboardTab.waitForURL(searchUrl, { timeout: 2500 });
  assert.equal(opened.length, 2);
  assert.deepEqual(await page.evaluate(() => cardActions), []);
  assert.equal(page.url(), url);
});

test("Netflix recovery ignores simulated clicks, modified input, other elements and edited URLs", async (t) => {
  const { page, opened } = await trackTabs(t);
  await page.addInitScript(cancelLinkEarly);
  await page.addInitScript(cancelLinkEarly, "keydown");
  const url = "https://www.netflix.com/browse";
  await page.goto(url);
  const link = page.locator(".flick-rate-ratings a");
  await link.waitFor({ timeout: 3500 });
  await link.evaluate((a) => a.click());
  await link.focus();
  await link.evaluate((a) =>
    a.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
    ),
  );
  await link.press("ControlOrMeta+Enter");
  // Start holding Enter elsewhere, then repeat the key over the link.
  await page.locator("#before").focus();
  await page.keyboard.down("Enter");
  await link.focus();
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await link.click({ modifiers: ["ControlOrMeta"] });
  await link.click({ button: "right" });
  assert.equal(await page.locator("body").getAttribute("data-menu"), "true");
  // Click the blank space next to the badge, then a native control and an
  // unrelated link with identical markup. The site still handles all three.
  await page.locator(".flick-rate-ratings").click({ position: { x: 190, y: 10 } });
  await link.evaluate((a) => {
    const play = document.createElement("button");
    play.id = "play";
    play.textContent = "Play";
    const lookalike = a.cloneNode(true);
    lookalike.id = "unrelated";
    document.querySelector("#preview").append(play, lookalike);
  });
  await page.locator("#play").click();
  await page.locator("#unrelated").click();
  assert.equal(await page.evaluate(() => cardActions.filter((s) => s === "click").length), 3);
  await link.evaluate((a) => (a.href = "https://www.imdb.com/title/tt9999999/"));
  await link.click();
  await link.press("Enter");
  await page.locator("#cardAction").click();
  await page.waitForURL(url + "#details", { timeout: 2500 });
  assert.equal(opened.length, 0);
});

for (const mode of ["rated", "missing", "unverified"]) {
  test("Netflix detail layout and activation with " + mode + " ratings", async (t) => {
    const page = await context.newPage();
    t.after(() => page.close());
    const url = "https://www.netflix.com/browse?detail&" + mode;
    await page.goto(url);
    const link = page.locator(".imdb-link");
    await link.waitFor({ timeout: 3500 });
    const expected = mode === "rated" ? "https://www.imdb.com/title/tt1234567/" : searchUrl;
    assert.equal(await link.count(), 1);
    assert.equal(await link.getAttribute("href"), expected);
    assert.equal(await page.locator(".flick-rating").count(), mode === "unverified" ? 1 : 3);
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 768 });
      const layout = await link.evaluate((a) => {
        const row = a.parentElement.getBoundingClientRect();
        const rect = (s) => document.querySelector(s).getBoundingClientRect();
        const synopsis = rect(".preview-modal-synopsis");
        const hit = a.getBoundingClientRect();
        return {
          aligned: Math.abs(row.left - synopsis.left) < 1,
          afterMetadata: row.top > rect("#metadata").bottom && row.top > rect("#controls").bottom,
          beforeSynopsis: row.bottom < synopsis.top,
          inside: a.parentElement.scrollWidth <= a.parentElement.clientWidth,
          direct: a.contains(document.elementFromPoint(hit.right - 10, hit.top + hit.height / 2)),
          height: row.height,
        };
      });
      assert.deepEqual(
        layout,
        {
          aligned: true,
          afterMetadata: true,
          beforeSynopsis: true,
          inside: true,
          direct: true,
          height: 20,
        },
        "width " + width,
      );
    }
    await page.locator("#controls button").last().focus();
    await page.keyboard.press("Tab");
    assert.ok(await link.evaluate((a) => a === document.activeElement));
    const [tab] = await Promise.all([
      context.waitForEvent("page", { timeout: 3000 }),
      mode === "missing" ? page.keyboard.press("Enter") : link.click(),
    ]);
    await tab.waitForURL(expected, { timeout: 3000 });
    assert.equal(page.url(), url);
    assert.deepEqual(await page.evaluate(() => cardActions), []);
    await tab.close();
  });
}

test("click after real error-cache expiry, with no site cancellation", async (t) => {
  const scenarios = [];
  for (const site of Object.keys(fixtures)) {
    const page = await context.newPage();
    t.after(() => page.close());
    const url = "https://www." + site + ".com/browse?expired";
    await page.goto(url);
    const link = page.getByRole("link", { name: /^Ratings temporarily unavailable/ });
    await link.hover({ timeout: 3500 });
    scenarios.push({ site, page, url, original: await link.elementHandle() });
  }
  // The extension runs in an isolated world with its own real 10s backoff.
  await new Promise((done) => setTimeout(done, 10200));
  for (const { site, page, url, original } of scenarios) {
    await t.test(site, async () => {
      const rect = await original.boundingBox();
      const opened = context.waitForEvent("page", { timeout: 2500 }).catch(() => null);
      await page.mouse.click(rect.x + rect.width - 10, rect.y + rect.height / 2);
      const tab = await opened;
      assert.ok(
        await original.evaluate((link) => link.isConnected),
        "Focus removed the clicked link",
      );
      assert.ok(tab, "No new tab after expiry");
      await tab.waitForURL(searchUrl, { timeout: 2500 });
      assert.equal(page.url(), url);
      await tab.close();
    });
  }
});

test("Prime series controls and verified scores open the series, not the film", async (t) => {
  const page = await context.newPage();
  t.after(() => page.close());
  await page.goto("https://www.primevideo.com/browse?raakh");
  const link = page.locator("a.imdb-link");
  await link.waitFor({ timeout: 3500 });
  assert.equal(await link.count(), 1);
  assert.equal(await link.getAttribute("href"), "https://www.imdb.com/title/tt35870921/");
  const [tab] = await Promise.all([context.waitForEvent("page", { timeout: 2500 }), link.click()]);
  await tab.waitForURL("https://www.imdb.com/title/tt35870921/", { timeout: 2500 });
  assert.deepEqual(await page.evaluate(() => cardActions), []);
  await tab.close();
});

test("only Netflix Search uses the worker for ordinary clicks", async (t) => {
  const { page, opened } = await trackTabs(t);
  const worker =
    context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker", { timeout: 3500 }));
  await worker.evaluate(() => {
    self.observed = [];
    self.observe = (m) => {
      self.observed.push(m);
    };
    chrome.runtime.onMessage.addListener(self.observe);
  });
  t.after(() => worker.evaluate(() => chrome.runtime.onMessage.removeListener(self.observe)));
  for (const [site, query, action] of [
    ["primevideo", "", "click"],
    ["netflix", "?rated", "click"],
    ["netflix", "?blocked", "Enter"],
    ["netflix", "?blocked", "click"],
  ]) {
    const url = "https://www." + site + ".com/browse" + query;
    await page.goto(url);
    const badge = page.locator("a.imdb-link");
    await badge.waitFor({ timeout: 3500 });
    const expected = await badge.getAttribute("href");
    const [tab] = await Promise.all([
      context.waitForEvent("page", { timeout: 3500 }),
      action === "Enter" ? badge.press("Enter") : badge.click(),
    ]);
    await tab.waitForURL(expected, { timeout: 3500 });
    assert.equal(page.url(), url);
    await tab.close();
  }
  const message = { type: "imdb-search", value: title + " 2026" };
  assert.deepEqual(await worker.evaluate(() => self.observed), [message, message]);
  assert.equal(opened.length, 4);
});

for (const [name, site, query, motion] of [
  ["hover rating", "netflix", "?rated", "no-preference"],
  ["hover Search", "netflix", "", "reduce"],
  ["expanded missing rating", "netflix", "?detail&missing", "no-preference"],
  ["Netflix episode", "netflix", "?episode", "reduce"],
  ["Prime preview", "primevideo", "", "no-preference"],
  ["Prime episode", "primevideo", "?episode", "reduce"],
]) {
  test("loading geometry and motion on " + name, async (t) => {
    const page = await context.newPage();
    let release;
    const waiting = new Promise((done) => {
      release = done;
    });
    t.after(async () => {
      release();
      await page.close();
    });
    await page.emulateMedia({ reducedMotion: motion });
    await page.route("https://flickrate-alpha.vercel.app/**", async (route) => {
      await waiting;
      await route.fallback();
    });
    await page.goto("https://www." + site + ".com/browse" + query);
    const pending = page.getByRole("status", { name: "Loading IMDb rating" });
    await pending.waitFor({ timeout: 3500 });
    const shape = await pending.evaluate((el) => {
      const style = getComputedStyle(el, "::after");
      return [
        el.offsetWidth,
        el.offsetHeight,
        style.width,
        style.height,
        style.animationName,
        style.animationIterationCount,
      ];
    });
    assert.deepEqual(shape, [
      98,
      20,
      "46px",
      "8px",
      motion === "reduce" ? "none" : "flick-rate-sheen",
      motion === "reduce" ? "1" : "6",
    ]);
    assert.equal(await page.locator(".flick-rate-ratings a").count(), 0);
    const row = page.locator(".flick-rate-ratings");
    const logo = await pending.locator("svg").elementHandle();
    const beforeLogo = await logo.boundingBox();
    const beforeRow = await row.boundingBox();
    const beforeNext = await page.locator("#cardAction").boundingBox();
    release();
    const link = page.locator(".imdb-link");
    await link.waitFor({ timeout: 3500 });
    assert.equal(await pending.count(), 0);
    assert.equal(await row.count(), 1);
    assert.equal(await link.count(), 1);
    assert.equal(await link.evaluate((a, icon) => a.firstElementChild === icon, logo), true);
    const afterLogo = await logo.boundingBox();
    const afterRow = await row.boundingBox();
    assert.deepEqual([afterRow.y, afterRow.height], [beforeRow.y, 20]);
    assert.deepEqual(await page.locator("#cardAction").boundingBox(), beforeNext);
    assert.deepEqual(afterLogo, beforeLogo);
    assert.equal(await page.locator(".flick-rate-loading").count(), 0);
  });
}

test("a stalled Netflix preview stops loading and opens Search after timeout", async (t) => {
  const { page, opened } = await trackTabs(t);
  let release;
  const delayed = new Promise((done) => {
    release = done;
  });
  t.after(() => release());
  await page.route("https://flickrate-alpha.vercel.app/**", async (route) => {
    await delayed;
    await route.fallback();
  });
  const url = "https://www.netflix.com/browse?blocked&rated";
  await page.goto(url);
  const loading = page.locator(".flick-rate-loading");
  await loading.waitFor({ timeout: 3500 });
  const logo = await loading.locator("svg").elementHandle();
  const link = page.getByRole("link", { name: /^Ratings lookup timed out/ });
  await link.waitFor({ timeout: 11500 });
  release();
  assert.equal(await loading.count(), 0);
  assert.equal(await link.evaluate((a, image) => a.firstElementChild === image, logo), true);
  assert.equal(await link.getAttribute("href"), searchUrl);
  const [tab] = await Promise.all([context.waitForEvent("page", { timeout: 3500 }), link.click()]);
  await tab.waitForURL(searchUrl, { timeout: 3000 });
  assert.equal(page.url(), url);
  assert.deepEqual(await page.evaluate(() => cardActions), []);
  assert.equal(await page.locator(".flick-rate-ratings").count(), 1);
  assert.equal(await link.count(), 1);
  assert.equal(opened.length, 1);
});
