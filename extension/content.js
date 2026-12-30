(() => {
  "use strict";
  const netflix = /(^|\.)netflix\.com$/.test(location.hostname);
  const cardSelector = netflix ? ".mini-modal" : '[data-testid="standard-mini-details"]';
  const episodeSelector = netflix
    ? ".titleCardList--container.episode-item"
    : '[data-testid="episode-list-item"]';
  const detailColumn = ".previewModal--detailsMetadata-left";
  const netflixModal =
    '.previewModal--container, [data-uia="previewModal--container"], .previewModal--wrapper, [role=dialog]';
  const selector = [cardSelector, episodeSelector, ...(netflix ? [detailColumn] : [])].join(",");
  const rowClass = "flick-rate-ratings";
  const imdbLinks = new WeakMap();
  const imdbLinkFor = (event) => event.composedPath().find((node) => imdbLinks.has(node));
  const unmodified = (e) => !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
  const originalLink = (link) => link.isConnected && link.href === imdbLinks.get(link)?.href;

  async function openBadge(link) {
    if (!currentBadge(link)) return;
    // Use the original lookup data, never the page's editable attributes.
    const { message } = imdbLinks.get(link);
    try {
      if (await chrome.runtime.sendMessage(message)) return;
    } catch {
      // An extension reload can invalidate this tab's content script.
    }
    // An absent reply does not establish that tab creation failed. Never retry.
    if (originalLink(link)) {
      link.title = "Use Open Link in New Tab or refresh Netflix and try again.";
      link.setAttribute("aria-label", link.title);
    }
  }

  // Some Netflix previews are themselves links. Take only a primary mouse
  // press on Search, before focus can rebuild the card or a site handler
  // can swallow the click. Keep the native anchor for all other gestures.
  let press;
  function clearPress(gesture) {
    if (!gesture || gesture !== press) return;
    gesture.listeners.abort();
    press = null;
  }

  function beginSearchPress(event, link) {
    const card = cardFor(link);
    if (
      !event.isPrimary ||
      event.pointerType !== "mouse" ||
      event.button !== 0 ||
      !unmodified(event) ||
      !originalLink(link) ||
      !link.matches(".flick-rate-search") ||
      !card?.matches(".mini-modal, " + detailColumn)
    )
      return;
    // A captured click also has a browser default. Its target must be
    // outside both the IMDb anchor and any enclosing title link.
    const outer = link.parentElement.closest("a[href], button");
    const capture = outer?.parentElement || link.parentElement;
    const { pointerId, clientX, clientY } = event;
    try {
      capture.setPointerCapture(pointerId);
    } catch {
      return; // Capture unavailable. Keep the ordinary click path.
    }
    const moved = (e) => Math.hypot(e.clientX - clientX, e.clientY - clientY) > 6;
    const listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    // A hover preview can replace its entire contents during a press.
    // Save the registered search while the original card is still mounted.
    const { message } = imdbLinks.get(link);
    const hoverSearch =
      card.matches(".mini-modal") && message.type === "imdb-search" && currentBadge(link)
        ? message.value
        : null;
    const gesture = { link, capture, pointerId, moved, listeners, hoverSearch };
    press = gesture;
    capture.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerId === pointerId && moved(e)) gesture.dragged = true;
      },
      options,
    );
    const endCapture = (e) => {
      if (!e.isTrusted || e.pointerId !== pointerId) return;
      // Losing capture while still pressed abandons our handling. On normal
      // release the browser reports lost capture just before the final click.
      if (e.type === "pointercancel" || e.buttons & 1) clearPress(gesture);
      else setTimeout(clearPress, 0, gesture);
    };
    window.addEventListener("lostpointercapture", endCapture, options);
    window.addEventListener("pointercancel", endCapture, options);
    // Pointer capture can synthesize a leave even without mouse movement.
    // Suppress just that transition if hit testing still puts us on the card.
    const hold = (e) => {
      if (
        e.relatedTarget === capture &&
        outer.contains(e.target) &&
        outer.contains(document.elementFromPoint(e.clientX, e.clientY))
      ) {
        e.stopImmediatePropagation();
      }
    };
    if (outer) {
      for (const type of ["pointerout", "pointerleave", "mouseout", "mouseleave"])
        capture.addEventListener(type, hold, options);
    }
  }

  function finishSearchPress(gesture, event) {
    // Some listeners swallow individual events. Decide once, even when
    // rejecting a drag or a recycled card, so later events cannot retry it.
    if (gesture.released) return;
    gesture.released = true;
    if (!unmodified(event) || gesture.dragged || gesture.moved(event)) return;
    const { link, capture, hoverSearch } = gesture;
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    if (link.contains(hit)) return void openBadge(link);

    // Recover only a detached hover Search under the same capture parent.
    // openBadge still validates the live card, route and unmodified href.
    if (link.isConnected || !hoverSearch || !capture.contains(hit)) return;
    const replacement = hit.closest("a.flick-rate-search");
    const message = imdbLinks.get(replacement)?.message;
    if (
      message?.type === "imdb-search" &&
      message.value === hoverSearch &&
      replacement.closest(selector)?.matches(".mini-modal")
    ) {
      void openBadge(replacement);
    }
  }

  function handleCapturedPress(event, link) {
    const gesture = press;
    if (!gesture || event.button !== 0) return false;
    const { type, target } = event;
    if (type === "mousedown") {
      if (link !== gesture.link && target !== gesture.capture) return false;
      // Focus transfer can make a hover card rebuild between down and up.
      event.preventDefault();
    } else {
      const release =
        (type === "pointerup" && event.pointerId === gesture.pointerId) ||
        type === "mouseup" ||
        (type === "click" && event.detail > 0);
      if (target !== gesture.capture || !release) return false;
      finishSearchPress(gesture, event);
      if (type === "click") {
        clearPress(gesture);
        event.preventDefault();
      }
    }
    event.stopImmediatePropagation();
    return true;
  }

  // Some previews wrap the entire card in a link. Protect only our own anchors
  // before the site's capture handlers can cancel them or start playback.
  // Let the browser handle the anchor whenever it still can.
  function protectLink(event) {
    const link = imdbLinkFor(event);
    if (netflix && event.isTrusted) {
      if (event.type === "pointerdown") {
        clearPress(press);
        if (link) beginSearchPress(event, link);
      } else if (handleCapturedPress(event, link)) return;
    }
    if (!link) return;
    if (event.type.startsWith("key") && event.key !== "Enter") return;
    event.stopImmediatePropagation();
    // A keyboard click, episode link or a lost capture can reach the anchor
    // directly. Keep native score links unless Netflix already canceled them.
    if (!netflix || !event.isTrusted || !unmodified(event)) return;
    const primary = event.type === "click" && event.button === 0;
    const enter =
      event.type === "keydown" &&
      event.defaultPrevented &&
      !event.repeat &&
      !event.isComposing &&
      document.activeElement === link;
    if (primary) {
      if (!event.defaultPrevented && imdbLinks.get(link).message.type !== "imdb-search") return;
      event.preventDefault();
      // A browser can retarget the final click after the captured release.
      if (event.detail > 0 && press?.released) return;
    }
    if (primary || enter) void openBadge(link);
  }
  for (const type of [
    "pointerdown",
    "mousedown",
    "pointerup",
    "mouseup",
    "click",
    "auxclick",
    "keydown",
    "keypress",
    "keyup",
  ]) {
    window.addEventListener(type, protectLink, {
      capture: true,
      passive: !netflix || (type !== "mousedown" && type !== "click"),
    });
  }

  const text = (node) => node?.textContent?.trim().replace(/\s+/g, " ") || "";
  const read = (scope, css) => text(scope.querySelector(css));
  function year(scope) {
    if (netflix) return FlickRateMatcher.yearOf(read(scope, ".year, [data-testid=release-year]"));
    // Prime can expose the release year as an accessible image. Ignore dates
    // from individual episodes and recommendations nested in the detail page.
    const years = new Set();
    for (const node of scope.querySelectorAll(
      '[data-testid="release-year"], [aria-label^="Released " i], img[alt^="Released " i]',
    )) {
      const card = node.closest(selector);
      if (card && card !== scope) continue;
      const label = node.getAttribute("aria-label") || node.alt || "";
      const value = FlickRateMatcher.yearOf(
        label.match(/^Released\s+(\d{4})$/i)?.[1] || text(node),
      );
      if (value) years.add(value);
    }
    return years.size === 1 ? [...years][0] : "";
  }

  function title(scope) {
    const art = scope.querySelector(
      netflix
        ? ".previewModal--boxart, .storyArt img, .playerModel--player__storyArt"
        : '[data-testid="title-art"]',
    );
    return (art?.alt || art?.querySelector("img")?.alt || text(art)).trim().replace(/\s+/g, " ");
  }

  function primeSeries(card) {
    if (card.querySelector('[data-testid="seasons-descriptor"]')) return true;
    // A resume button can be the only series marker. An episode's runtime is
    // not evidence for a same-named film. Avoid matching the synopsis or title.
    const controls = card.querySelectorAll(
      'button, [role="button"], a[href], [data-testid="play-button"]',
    );
    const signal =
      /\b(?:(?:episodes?|seasons?)\s*\d+|\d+\s+(?:episodes?|seasons?)|S\d+\s*E\d+|(?:resume|watch|play)\s+episode)\b/i;
    return Array.from(controls).some((control) => {
      if (control.closest("." + rowClass)) return false;
      return [control.getAttribute("aria-label"), control.title, text(control)].some((value) =>
        signal.test(value),
      );
    });
  }

  // Netflix can nest two mini-modals around one metadata slot. The inner
  // wrapper may have no artwork. Give the slot to the closest titled preview
  // and use that same owner for rendering, event handling and validation.
  function cardFor(node) {
    let card = node.closest?.(selector);
    while (netflix && card?.matches(cardSelector) && !title(card)) {
      const parent = card.parentElement?.closest(cardSelector);
      if (!parent) break;
      card = parent;
    }
    return card;
  }

  function cardInfo(card) {
    const detail = netflix && card.matches(detailColumn);
    const modal = detail ? card.closest(netflixModal) : null;
    // Place the badge in the synopsis column, outside all action buttons.
    // Wait for a real description instead of guessing from the cast or episodes.
    const before = detail ? description(card) : null;
    const slot = detail
      ? before?.parentElement
      : netflix
        ? card.querySelector(".previewModal--metadatAndControls-container")
        : card;
    const target = netflix && !detail && slot && cardFor(slot) !== card ? null : slot;
    const duration = read(card, netflix ? ".duration" : '[data-testid="runtime"]');
    const series = netflix
      ? /\b(seasons?|episodes?|limited series|mini-?series)\b/i.test(duration) ||
        !!modal?.querySelector(".episodeSelector-dropdown")
      : primeSeries(card);
    const hours = duration.match(/(\d+)\s*h/i);
    const minutes = duration.match(/(\d+)\s*m/i);
    const runtime = series ? 0 : Number(hours?.[1] || 0) * 60 + Number(minutes?.[1] || 0);
    return {
      target,
      before,
      query: {
        title: detail ? detailTitle(modal) : title(card),
        year: year(card),
        runtime,
        type: series ? "series" : runtime ? "movie" : "",
      },
    };
  }

  function description(column) {
    const synopsis = column.querySelector(
      '.preview-modal-synopsis, [data-uia="title-description"], p.previewModal--text',
    );
    if (synopsis) return synopsis;
    const paragraphs = column.querySelectorAll(":scope > p");
    return paragraphs.length === 1 ? paragraphs[0] : null;
  }

  function detailTitle(modal) {
    if (!modal || modal.matches(".mini-modal")) return "";
    // Recommended titles can have their own artwork inside the dialog.
    const art = modal.querySelectorAll(
      ".storyArt img[alt], img.playerModel--player__storyArt[alt]",
    );
    const names = new Set(Array.from(art, (image) => image.alt.trim()).filter(Boolean));
    return names.size === 1 ? [...names][0] : "";
  }

  function episodeInfo(card) {
    const scope =
      card.closest(netflix ? netflixModal : '[data-testid="detailpage-main"]') || document;
    const headings = scope.querySelectorAll(
      netflix
        ? ".storyArt img, .playerModel--player__storyArt"
        : '[data-testid="detailpage-main"] h1, :scope > h1',
    );
    const heading = headings.length === 1 ? headings[0] : null;
    const series =
      headings.length > 1
        ? ""
        : heading?.alt?.trim() || text(heading) || (scope === document ? "" : title(scope));
    let target, season, episode, episodeName;
    if (netflix) {
      season = read(scope, ".episodeSelector-dropdown button").match(/\bSeason\s*(\d+)\b/i)?.[1];
      episode = read(card, ".titleCard-title_index").match(/^(\d+)\.?$/)?.[1];
      episodeName = read(card, ".titleCard-title_text");
      target =
        card.querySelector(".titleCard-duration")?.parentElement ||
        card.querySelector(".titleCard-title_text")?.parentElement;
    } else {
      const label =
        card.querySelector('[data-automation-id^="ep-title-episode-"]') ||
        card.querySelector('h3, [role="heading"][aria-level="3"]');
      const heading = text(label);
      const parts = heading.match(/^S(\d+)\s*E(\d+)\s*[-–—:]?\s*(.*)$/i);
      // "1. Gumshuda" identifies an episode for Search, but gives no season.
      const numbered = heading.match(/^(\d+)\.\s+(.+)$/);
      season = parts?.[1];
      episode = parts?.[2] || numbered?.[1];
      episodeName = numbered?.[2] || (label && read(label, "span.P1uAb6")) || parts?.[3] || "";
      target = card.querySelector('[data-testid="episode-metadata"]') || label?.parentElement;
    }
    return {
      target,
      query: {
        title: series,
        type: "series",
        isEpisode: true,
        year: scope === document ? "" : year(scope),
        season: season && Number(season),
        episode: episode && Number(episode),
        episodeName,
      },
    };
  }

  let logoNumber = 0;
  function addLogo(element, svg) {
    // Keep inline SVG references local to this badge even on long episode lists.
    const prefix = "flick-rate-" + ++logoNumber + "-";
    element.innerHTML = svg.replace(/(id="|xlink:href="#)([\w-]+)/g, "$1" + prefix + "$2");
    element.firstElementChild.setAttribute("aria-hidden", "true");
  }

  function loadingRow(isEpisode) {
    const row = document.createElement("div");
    row.className =
      rowClass +
      " " +
      (!isEpisode
        ? "flick-rate-card-ratings"
        : netflix
          ? "flick-rate-episode-ratings"
          : "flick-rate-prime-episode-ratings");
    row.setAttribute("aria-busy", "true");
    const badge = document.createElement("span");
    badge.className = "flick-rating flick-rate-loading";
    badge.setAttribute("role", "status");
    badge.setAttribute("aria-label", "Loading IMDb rating");
    addLogo(badge, imdbLOGO);
    row.append(badge);
    return { row, badge, logo: badge.firstElementChild };
  }

  function showResult({ row, logo }, result, query) {
    const { isEpisode, title, year, episodeName } = query;
    const data =
      result.kind === "matched" && FlickRateMatcher.validId(result.data?.imdbID) ? result.data : {};
    const imdb = data.imdbRating;
    const rated = typeof imdb === "string" && /^(?:[1-9](?:\.\d)?|10(?:\.0)?)$/.test(imdb);
    const queryText = [title, year, episodeName].filter(Boolean).join(" ");
    const reason = result.timedOut
      ? "Ratings lookup timed out."
      : result.kind === "error"
        ? "Ratings temporarily unavailable."
        : result.kind === "matched"
          ? "No IMDb rating available."
          : "Could not verify this title.";
    const link = document.createElement("a");
    link.className = "flick-rating imdb-link" + (rated ? "" : " flick-rate-search");
    link.href = rated
      ? "https://www.imdb.com/title/" + data.imdbID + "/"
      : "https://www.imdb.com/find/?" + new URLSearchParams({ q: queryText });
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.title = rated
      ? queryText + " on IMDb, " + imdb + " out of 10"
      : reason + " Search IMDb for " + queryText;
    link.setAttribute("aria-label", link.title);
    imdbLinks.set(link, {
      href: link.href,
      message: rated
        ? { type: "imdb-title", value: data.imdbID }
        : { type: "imdb-search", value: queryText },
    });
    // Keep the same row and logo through the transition.
    link.append(logo, rated ? imdb : "Search ↗");
    row.replaceChildren(link);
    row.removeAttribute("aria-busy");

    function addScore(name, logo, score) {
      const separator = document.createElement("span");
      separator.textContent = isEpisode ? "•" : "|";
      separator.setAttribute("aria-hidden", "true");
      const item = document.createElement("span");
      item.className = "flick-rating";
      item.setAttribute("aria-label", name + " " + score);
      item.style.color =
        name === "Metacritic"
          ? isEpisode
            ? "#51cf66"
            : "#01ca5f"
          : isEpisode
            ? "#ff6b6b"
            : "#fa320a";
      addLogo(item, logo);
      item.append(score);
      row.append(separator, item);
    }
    const rt = Array.isArray(data.Ratings)
      ? data.Ratings.find((item) => item?.Source === "Rotten Tomatoes")?.Value
      : null;
    if (typeof rt === "string" && /^(?:0|[1-9]\d?|100)%$/.test(rt))
      addScore("Rotten Tomatoes", rotLOGO, rt);
    if (typeof data.Metascore === "string" && /^(?:0|[1-9]\d?|100)$/.test(data.Metascore))
      addScore("Metacritic", metLOGO, data.Metascore);
    return link;
  }

  const states = new WeakMap();
  function activeDetailColumn(card) {
    const modal = card.closest(netflixModal);
    if (!modal) return false;
    // Responsive transitions can briefly leave two copies of the same column.
    // Prefer the mounted one so a focused link survives the transition.
    const visible = Array.from(modal.querySelectorAll(detailColumn)).filter(
      (column) =>
        column.closest(netflixModal) === modal &&
        !column.closest('[hidden], [aria-hidden="true"]') &&
        description(column),
    );
    return (visible.find((column) => states.has(column)) || visible[0]) === card;
  }

  const info = (card) => (card.matches(episodeSelector) ? episodeInfo(card) : cardInfo(card));
  const cardKey = (query) => JSON.stringify([location.href, query]);
  function currentBadge(link) {
    const card = cardFor(link);
    const state = states.get(card);
    return originalLink(link) && state?.badge === link && state.key === cardKey(info(card).query);
  }

  function refresh(card, reopen = false) {
    const old = states.get(card);
    const detail = netflix && card.matches(detailColumn);
    if (
      card.hidden ||
      card.getAttribute("aria-hidden") === "true" ||
      (detail && !activeDetailColumn(card))
    ) {
      old?.row.remove();
      if (detail)
        card.querySelectorAll(".flick-rate-detail-ratings").forEach((row) => row.remove());
      states.delete(card);
      return;
    }
    const { target, before, query } = info(card);
    const key = cardKey(query);
    if (
      old &&
      old.key === key &&
      old.row.firstElementChild === old.badge &&
      old.badge.firstElementChild === old.logo &&
      (!before || old.row.nextElementSibling === before) &&
      (!reopen || Date.now() < old.expires)
    ) {
      if (old.row.parentNode === target) return;
      // A replaced metadata container does not invalidate a completed Search.
      // Reuse the link only if the full route and query still match.
      const registered = imdbLinks.get(old.badge);
      if (
        netflix &&
        card.matches(cardSelector) &&
        target &&
        old.row.parentElement?.isConnected === false &&
        registered?.message.type === "imdb-search" &&
        old.badge.href === registered.href
      ) {
        target.querySelectorAll(":scope > ." + rowClass).forEach((row) => row.remove());
        target.append(old.row);
        return;
      }
    }
    old?.row.remove();
    states.delete(card);
    if (!target || !query.title || !card.isConnected) return;
    // A site may clone a rendered card, including a previous extension row.
    target.querySelectorAll(":scope > ." + rowClass).forEach((row) => row.remove());
    const state = { key, ...loadingRow(query.isEpisode), expires: Infinity };
    const { row } = state;
    states.set(card, state);
    if (before) row.classList.add("flick-rate-detail-ratings");
    target.insertBefore(row, before || null);
    const undatedPrimeSeries =
      !netflix && !query.isEpisode && query.type === "series" && !query.year;
    const lookup = undatedPrimeSeries
      ? Promise.resolve({ kind: "unverified", expires: Infinity })
      : FlickRateLookup(query);
    lookup.then((result) => {
      if (states.get(card) !== state || !card.isConnected || !card.matches(selector)) return;
      const latest = info(card);
      if (latest.target !== target || latest.before !== before || key !== cardKey(latest.query)) {
        refresh(card);
        return;
      }
      state.expires = result.expires;
      state.badge = showResult(state, result, query);
    });
  }

  let scheduled = false;
  let route = location.href;
  function scan() {
    scheduled = false;
    route = location.href;
    document.querySelectorAll(selector).forEach((card) => refresh(card));
  }
  function schedule() {
    if (!scheduled) {
      scheduled = true;
      requestAnimationFrame(scan);
    }
  }

  //////// LOGOS /////////

  const imdbLOGO = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" preserveAspectRatio="xMidYMid meet" viewBox="0 0 575 289.83" width="40" height="20"><defs><path d="M575 24.91C573.44 12.15 563.97 1.98 551.91 0C499.05 0 76.18 0 23.32 0C10.11 2.17 0 14.16 0 28.61C0 51.84 0 237.64 0 260.86C0 276.86 12.37 289.83 27.64 289.83C79.63 289.83 495.6 289.83 547.59 289.83C561.65 289.83 573.26 278.82 575 264.57C575 216.64 575 48.87 575 24.91Z" id="d1pwhf9wy2"/><path d="M69.35 58.24L114.98 58.24L114.98 233.89L69.35 233.89L69.35 58.24Z" id="g5jjnq26yS"/><path d="M201.2 139.15C197.28 112.38 195.1 97.5 194.67 94.53C192.76 80.2 190.94 67.73 189.2 57.09C185.25 57.09 165.54 57.09 130.04 57.09L130.04 232.74L170.01 232.74L170.15 116.76L186.97 232.74L215.44 232.74L231.39 114.18L231.54 232.74L271.38 232.74L271.38 57.09L211.77 57.09L201.2 139.15Z" id="i3Prh1JpXt"/><path d="M346.71 93.63C347.21 95.87 347.47 100.95 347.47 108.89C347.47 115.7 347.47 170.18 347.47 176.99C347.47 188.68 346.71 195.84 345.2 198.48C343.68 201.12 339.64 202.43 333.09 202.43C333.09 190.9 333.09 98.66 333.09 87.13C338.06 87.13 341.45 87.66 343.25 88.7C345.05 89.75 346.21 91.39 346.71 93.63ZM367.32 230.95C372.75 229.76 377.31 227.66 381.01 224.67C384.7 221.67 387.29 217.52 388.77 212.21C390.26 206.91 391.14 196.38 391.14 180.63C391.14 174.47 391.14 125.12 391.14 118.95C391.14 102.33 390.49 91.19 389.48 85.53C388.46 79.86 385.93 74.71 381.88 70.09C377.82 65.47 371.9 62.15 364.12 60.13C356.33 58.11 343.63 57.09 321.54 57.09C319.27 57.09 307.93 57.09 287.5 57.09L287.5 232.74L342.78 232.74C355.52 232.34 363.7 231.75 367.32 230.95Z" id="a4ov9rRGQm"/><path d="M464.76 204.7C463.92 206.93 460.24 208.06 457.46 208.06C454.74 208.06 452.93 206.98 452.01 204.81C451.09 202.65 450.64 197.72 450.64 190C450.64 185.36 450.64 148.22 450.64 143.58C450.64 135.58 451.04 130.59 451.85 128.6C452.65 126.63 454.41 125.63 457.13 125.63C459.91 125.63 463.64 126.76 464.6 129.03C465.55 131.3 466.03 136.15 466.03 143.58C466.03 146.58 466.03 161.58 466.03 188.59C465.74 197.84 465.32 203.21 464.76 204.7ZM406.68 231.21L447.76 231.21C449.47 224.5 450.41 220.77 450.6 220.02C454.32 224.52 458.41 227.9 462.9 230.14C467.37 232.39 474.06 233.51 479.24 233.51C486.45 233.51 492.67 231.62 497.92 227.83C503.16 224.05 506.5 219.57 507.92 214.42C509.34 209.26 510.05 201.42 510.05 190.88C510.05 185.95 510.05 146.53 510.05 141.6C510.05 131 509.81 124.08 509.34 120.83C508.87 117.58 507.47 114.27 505.14 110.88C502.81 107.49 499.42 104.86 494.98 102.98C490.54 101.1 485.3 100.16 479.26 100.16C474.01 100.16 467.29 101.21 462.81 103.28C458.34 105.35 454.28 108.49 450.64 112.7C450.64 108.89 450.64 89.85 450.64 55.56L406.68 55.56L406.68 231.21Z" id="fk968BpsX"/></defs><g><g><g><use xlink:href="#d1pwhf9wy2" opacity="1" fill="#f6c700" fill-opacity="1"/><g><use xlink:href="#d1pwhf9wy2" opacity="1" fill-opacity="0" stroke="#000000" stroke-width="1" stroke-opacity="0"/></g></g><g><use xlink:href="#g5jjnq26yS" opacity="1" fill="#000000" fill-opacity="1"/><g><use xlink:href="#g5jjnq26yS" opacity="1" fill-opacity="0" stroke="#000000" stroke-width="1" stroke-opacity="0"/></g></g><g><use xlink:href="#i3Prh1JpXt" opacity="1" fill="#000000" fill-opacity="1"/><g><use xlink:href="#i3Prh1JpXt" opacity="1" fill-opacity="0" stroke="#000000" stroke-width="1" stroke-opacity="0"/></g></g><g><use xlink:href="#a4ov9rRGQm" opacity="1" fill="#000000" fill-opacity="1"/><g><use xlink:href="#a4ov9rRGQm" opacity="1" fill-opacity="0" stroke="#000000" stroke-width="1" stroke-opacity="0"/></g></g><g><use xlink:href="#fk968BpsX" opacity="1" fill="#000000" fill-opacity="1"/><g><use xlink:href="#fk968BpsX" opacity="1" fill-opacity="0" stroke="#000000" stroke-width="1" stroke-opacity="0"/></g></g></g></g></svg>`;

  const rotLOGO = `
<svg xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://www.w3.org/2000/svg" xmlns:cc="http://creativecommons.org/ns#" xmlns:dc="http://purl.org/dc/elements/1.1/" id="svg3390" height="20" viewBox="0 0 138.75 141.25" width="19" version="1.1">
 <metadata id="metadata3396">
  <rdf:RDF>
   <cc:Work rdf:about="">
    <dc:format>image/svg+xml</dc:format>
    <dc:type rdf:resource="http://purl.org/dc/dcmitype/StillImage"/>
    <dc:title/>
   </cc:Work>
  </rdf:RDF>
 </metadata>
 <g id="layer1" fill="#f93208">
  <path id="path3412" d="m20.154 40.829c-28.149 27.622-13.657 61.011-5.734 71.931 35.254 41.954 92.792 25.339 111.89-5.9071 4.7608-8.2027 22.554-53.467-23.976-78.009z"/>
  <path id="path3471" d="m39.613 39.265 4.7778-8.8607 28.406-5.0384 11.119 9.2082z"/>
 </g>
 <g id="layer2">
  <path id="path3437" d="m39.436 8.5696 8.9682-5.2826 6.7569 15.479c3.7925-6.3226 13.79-16.316 24.939-4.6684-4.7281 1.2636-7.5161 3.8553-7.7397 8.4768 15.145-4.1697 31.343 3.2127 33.539 9.0911-10.951-4.314-27.695 10.377-41.771 2.334 0.009 15.045-12.617 16.636-19.902 17.076 2.077-4.996 5.591-9.994 1.474-14.987-7.618 8.171-13.874 10.668-33.17 4.668 4.876-1.679 14.843-11.39 24.448-11.425-6.775-2.467-12.29-2.087-17.814-1.475 2.917-3.961 12.149-15.197 28.625-8.476z" fill="#02902e"/>
 </g>
</svg>
`;

  const metLOGO = `
<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 40 40">
  <title>Metacritic logo</title>
  <path d="M36.978 19.49a17.49 17.49 0 1 1 0-.021" fill="#000"/>
  <path d="m17.209 32.937 3.41-3.41-6.567-6.567c-.276-.276-.576-.622-.737-1.014-.369-.783-.53-2.004.369-2.903 1.106-1.106 2.58-.645 4.009.784l6.313 6.313 3.41-3.41-6.59-6.59c-.276-.276-.599-.691-.76-1.037-.438-.898-.415-2.027.392-2.834 1.129-1.129 2.603-.714 4.24.922l6.128 6.129 3.41-3.41L27.6 9.274c-3.364-3.364-6.52-3.249-8.686-1.083-.83.83-1.337 1.705-1.59 2.696a6.71 6.71 0 0 0-.092 2.81l-.046.047c-1.66-.691-3.549-.277-5 1.175-1.936 1.935-1.866 3.986-1.636 5.184l-.07.07-1.681-1.36-2.95 2.949c1.037.945 2.282 2.097 3.687 3.502l7.673 7.673Z" fill="#F2F2F2"/>
  <path d="M19.982 0A20 20 0 1 0 40 20v-.024A20 20 0 0 0 19.982 0Zm-.091 4.274A15.665 15.665 0 0 1 35.57 19.921v.018A15.665 15.665 0 1 1 19.89 4.274Z" fill="#FFBD3F"/>
</svg>`;

  const observer = new MutationObserver((records) => {
    for (const mutation of records) {
      const node = mutation.target;
      if (mutation.type === "attributes" && states.has(node) && !node.matches(selector)) {
        states.get(node).row.remove();
        states.delete(node);
      }
      if (mutation.type === "childList") {
        for (const removed of mutation.removedNodes) {
          if (removed.nodeType !== 1 || removed.matches("." + rowClass)) continue;
          for (const card of [removed, ...removed.querySelectorAll(selector)]) {
            states.get(card)?.row.remove();
            states.delete(card);
          }
        }
        const addedRows = [...mutation.addedNodes].filter((n) => n.classList?.contains(rowClass));
        if (addedRows.length) {
          // A reinserted copy has no registered anchors. Keep the active row
          // and its focus, and discard only duplicate siblings in this slot.
          const active = states.get(cardFor(node))?.row;
          if (active?.parentNode === node) {
            for (const row of addedRows) {
              if (row !== active && row.parentNode === node) row.remove();
            }
            if (addedRows.length === mutation.addedNodes.length) continue;
          }
        }
      }
      if (scheduled) continue;
      if (
        route !== location.href ||
        node.parentElement?.closest(selector) ||
        node.matches?.(selector) ||
        node.closest?.(netflix ? netflixModal : "[role=dialog], [data-testid=detailpage-main]") ||
        [...mutation.addedNodes].some(
          (n) => n.matches?.(selector) || n.querySelector?.(selector),
        ) ||
        node.parentElement?.closest(".episodeSelector-dropdown, .storyArt") ||
        node.matches?.(".episodeSelector-dropdown, .storyArt")
      )
        schedule();
    }
  });
  function start() {
    if (!document.body) return;
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "alt",
        "class",
        "data-testid",
        "data-automation-id",
        "aria-hidden",
        "hidden",
        "aria-label",
        "title",
      ],
    });
    scan();
  }
  for (const event of ["pointerover", "focusin"]) {
    document.addEventListener(event, (e) => {
      const card = cardFor(e.target);
      // Focusing the link happens between mousedown and click. Refreshing an
      // expired result here would remove the very anchor being activated.
      if (card && !card.contains(e.relatedTarget)) refresh(card, !imdbLinkFor(e));
    });
  }
  window.addEventListener("popstate", schedule);
  window.addEventListener("hashchange", schedule);
  window.navigation?.addEventListener("currententrychange", schedule);
  window.addEventListener("pageshow", schedule);
  // Register activation protection at document_start, then read the completed DOM.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
