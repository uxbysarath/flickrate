// ==================== CONFIGURATION ====================
const OMDB_API_KEY = "https://flickrate-alpha.vercel.app/api/ratings?";

// ==================== PLATFORM DETECTION ====================
function detectPlatform() {
  if (window.location.hostname.includes("netflix.com")) return "netflix";
  if (window.location.hostname.includes("primevideo.com")) return "prime";
  return null;
}

function cleanTitle(title) {
  return title.replace(/[():!?'"]/g, "").trim();
}

function parseRuntime(runtimeStr) {
  console.log("Parsing runtime:", runtimeStr);
  if (!runtimeStr) return 0;

  const hourMatch = runtimeStr.match(/(\d+)h/);
  const minMatch = runtimeStr.match(/(\d+)m/);
  const minOnlyMatch = runtimeStr.match(/(\d+)\s*min/);

  if (hourMatch || minMatch) {
    const hours = hourMatch ? parseInt(hourMatch[1]) : 0;
    const minutes = minMatch ? parseInt(minMatch[1]) : 0;
    const total = hours * 60 + minutes;
    console.log("Converted to minutes:", total);
    return total;
  } else if (minOnlyMatch) {
    const total = parseInt(minOnlyMatch[1]);
    console.log("Converted to minutes:", total);
    return total;
  }
  return 0;
}

// ==================== API SERVICE ====================
async function fetchOMDbData(title, options = {}) {
  console.log("Fetching OMDb data for:", title, "Options:", options);

  const params = new URLSearchParams({});

  if (options.isTV && !options.isEpisode) {
    params.append("s", title);
    params.append("type", "series");
    if (options.releaseYear) params.append("y", options.releaseYear);
  } else if (options.isTV && options.isEpisode) {
    params.append("t", title);
    params.append("Season", options.seasonNumber);
    params.append("Episode", options.episodeNumber);
  } else {
    params.append("t", title);
    params.append("type", "movie");
    if (options.releaseYear) params.append("y", options.releaseYear);
  }

  const searchUrl = `https://flickrate-alpha.vercel.app/api/ratings?${params}`;
  console.log("Search URL:", searchUrl);

  try {
    const response = await fetch(searchUrl);
    const data = await response.json();
    console.log("OMDb response:", data);

    if (data.Response === "False") {
      console.log("OMDb error:", data.Error);

      if (!options.isTV && options.releaseYear) {
        console.log("Trying movie search without year...");
        params.delete("y");
        const fallbackUrl = `https://flickrate-alpha.vercel.app/api/ratings?${params}`;
        const fallbackRes = await fetch(fallbackUrl);
        const fallbackData = await fallbackRes.json();
        if (fallbackData.Response === "True") return fallbackData;
      }

      if (options.isTV && !options.isEpisode) {
        console.log("Trying TV search to get multiple results...");
        const tvSearchUrl = `https://flickrate-alpha.vercel.app/api/ratings?&s=${encodeURIComponent(
          title
        )}&type=series`;
        const tvSearchRes = await fetch(tvSearchUrl);
        const tvSearchData = await tvSearchRes.json();
        if (
          tvSearchData.Response === "True" &&
          tvSearchData.Search?.length > 0
        ) {
          const firstResult = tvSearchData.Search[0];
          const detailsUrl = `https://flickrate-alpha.vercel.app/api/ratings?&i=${firstResult.imdbID}`;
          const detailsRes = await fetch(detailsUrl);
          return await detailsRes.json();
        }
      }
      return null;
    }
    return data;
  } catch (e) {
    console.error("OMDb API error:", e);
    return null;
  }
}

// ==================== UI DISPLAY FUNCTIONS ====================
function createRatingsElement(ratings, imdbID, isEpisode = false) {
  console.log(
    "Creating ratings element with IMDb ID:",
    imdbID,
    "Is episode:",
    isEpisode
  );

  const div = document.createElement("div");
  div.className = "flick-rate-ratings";

  if (isEpisode) {
    // EPISODE STYLE
    div.className += " flick-rate-episode-ratings";
    div.style.marginTop = "2px";
    div.style.fontSize = "14px";
    div.style.fontWeight = "500";
    div.style.display = "inline-flex";
    div.style.alignItems = "center";
    div.style.position = "absolute";
    div.style.right = "144px";
  } else {
    // CARD STYLE (for mini-modals)
    div.style.marginTop = "8px";
    div.style.fontSize = "14px";
    div.style.fontWeight = "500";
    div.style.alignItems = "center";
    div.style.display = "flex";
    div.style.gap = "8px";
  }

  // Create IMDb link
  let imdbHTML = "";
  if (ratings.imdb && ratings.imdb !== "N/A") {
    const imdbLink = `https://www.imdb.com/title/${imdbID}/`;
    imdbHTML = `<a href="${imdbLink}" target="_blank" class="flick-rating imdb-link" style="color: #f5c518; text-decoration: none;">
      ${imdbLOGO} ${ratings.imdb}
    </a>`;
  }

  // RT and Metacritic as plain text
  const rtHTML =
    ratings.rottenTomatoes && ratings.rottenTomatoes !== "N/A"
      ? `<span class="flick-rating" style="color: ${
          isEpisode ? "#ff6b6b" : "#fa320a"
        };}">${rotLOGO} ${ratings.rottenTomatoes}</span>`
      : "";

  const metaHTML =
    ratings.metacritic && ratings.metacritic !== "N/A"
      ? `<span class="flick-rating" style="color: ${
          isEpisode ? "#51cf66" : "#01ca5f"
        };}">${metLOGO} ${ratings.metacritic}</span>`
      : "";

  // Add separators between ratings
  let separator = isEpisode
    ? '<span style="color: #666; margin: 0 4px;">•</span>'
    : '<span style="margin: 0 4px;">|</span>';

  if (imdbHTML && rtHTML && metaHTML) {
    div.innerHTML = imdbHTML + separator + rtHTML + separator + metaHTML;
  } else if (imdbHTML && rtHTML) {
    div.innerHTML = imdbHTML + separator + rtHTML;
  } else if (imdbHTML && metaHTML) {
    div.innerHTML = imdbHTML + separator + metaHTML;
  } else if (rtHTML && metaHTML) {
    div.innerHTML = rtHTML + separator + metaHTML;
  } else {
    div.innerHTML = imdbHTML + rtHTML + metaHTML;
  }

  // Style the links/spans
  div.querySelectorAll(".flick-rating").forEach((span) => {
    span.style.display = "flex";
    span.style.gap = "8px";
    span.style.flexDirection = "row";
    span.style.alignItems = "center";
    span.style.cursor = "pointer";
  });

  // Add hover effect for IMDb link
  const imdbLink = div.querySelector(".imdb-link");
  if (imdbLink) {
    imdbLink.addEventListener("mouseenter", () => {
      imdbLink.style.textDecoration = "underline";
    });
    imdbLink.addEventListener("mouseleave", () => {
      imdbLink.style.textDecoration = "none";
    });
  }

  return div;
}

// ==================== NETFLIX FUNCTIONS ====================
function getNetflixTitle(miniModal) {
  const img = miniModal.querySelector(".previewModal--boxart");
  const title = img?.alt || "";
  console.log("Netflix raw title:", title);
  return cleanTitle(title);
}

function getNetflixTypeAndRuntime(miniModal) {
  const runtimeEl = miniModal.querySelector(".duration");
  const runtimeStr = runtimeEl?.textContent || "";
  console.log("Netflix runtime string:", runtimeStr);

  const isTV =
    runtimeStr.toLowerCase().includes("season") ||
    runtimeStr.toLowerCase().includes("episodes");
  let runtimeMinutes = isTV ? 0 : parseRuntime(runtimeStr);

  return { isTV, runtimeMinutes };
}

function getNetflixEpisodeDetails(episodeCard) {
  console.log("Getting Netflix episode details");

  const seasonDropdown = document.querySelector(
    '.episodeSelector-dropdown button[aria-label="dropdown-menu-trigger-button"]'
  );
  let seasonNumber = 1;
  if (seasonDropdown) {
    const dropdownText = seasonDropdown.textContent || "";
    const seasonMatch = dropdownText.match(/Season\s*(\d+)/i);
    if (seasonMatch) seasonNumber = parseInt(seasonMatch[1]);
  }

  const episodeIndexEl = episodeCard.querySelector(".titleCard-title_index");
  let episodeNumber = parseInt(episodeIndexEl?.textContent || "1");
  console.log("Episode number:", episodeNumber);

  return { seasonNumber, episodeNumber };
}

function getSeriesTitleFromNetflix() {
  console.log("Getting series title from Netflix");

  const storyArtImg = document.querySelector(
    ".storyArt img, .playerModel--player__storyArt"
  );
  if (storyArtImg?.alt) {
    const seriesTitle = cleanTitle(storyArtImg.alt);
    console.log("Found series title from storyArt:", seriesTitle);
    return seriesTitle;
  }

  const dropdown = document.querySelector(
    '.episodeSelector-dropdown button[aria-label="dropdown-menu-trigger-button"]'
  );
  if (dropdown) {
    const text = dropdown.textContent || "";
    if (!text.match(/Season\s*\d+/i)) {
      const seriesTitle = cleanTitle(text);
      console.log("Found series title from dropdown:", seriesTitle);
      return seriesTitle;
    }
  }

  const miniModalImg = document.querySelector(".previewModal--boxart");
  if (miniModalImg?.alt) {
    const seriesTitle = miniModalImg.alt.split(":")[0].trim();
    console.log("Found series title from mini-modal:", seriesTitle);
    return cleanTitle(seriesTitle);
  }

  console.log("Could not determine series title");
  return null;
}

async function addRatingsToNetflixEpisode(episodeCard) {
  console.log("Adding ratings to Netflix episode card");

  if (episodeCard.querySelector(".flick-rate-episode-ratings")) {
    console.log("Ratings already exist for this episode");
    return;
  }

  const seriesTitle = getSeriesTitleFromNetflix();
  if (!seriesTitle) {
    console.log("Could not get series title");
    return;
  }

  const { seasonNumber, episodeNumber } = getNetflixEpisodeDetails(episodeCard);
  const episodeData = await fetchOMDbData(seriesTitle, {
    isTV: true,
    isEpisode: true,
    seasonNumber: seasonNumber,
    episodeNumber: episodeNumber,
  });

  if (!episodeData) {
    console.log("No episode data found");
    return;
  }

  console.log("Episode data found:", episodeData.Title);
  const ratings = {
    imdb: episodeData.imdbRating || "N/A",
    metacritic: episodeData.Metascore || "N/A",
    rottenTomatoes:
      episodeData.Ratings?.find((r) => r.Source === "Rotten Tomatoes")?.Value ||
      "N/A",
  };

  const ratingsElement = createRatingsElement(
    ratings,
    episodeData.imdbID,
    true
  );
  ratingsElement.className = "flick-rate-ratings flick-rate-episode-ratings";

  const metadataWrapper = episodeCard.querySelector(
    ".titleCardList--metadataWrapper"
  );
  const durationSpan = episodeCard.querySelector(".titleCard-duration");

  if (metadataWrapper && durationSpan) {
    durationSpan.insertAdjacentElement("afterend", ratingsElement);
    console.log("Episode ratings added");
  } else {
    const titleText = episodeCard.querySelector(".titleCard-title_text");
    if (titleText?.parentElement) {
      titleText.parentElement.appendChild(ratingsElement);
      console.log("Episode ratings added to title parent");
    } else {
      console.log("Could not find insertion point for episode ratings");
    }
  }
}

// ==================== PRIME FUNCTIONS ====================
function getPrimeTitle(card) {
  const titleEl = card.querySelector('[data-testid="title-art"]');
  const title = titleEl?.textContent || "";
  console.log("Prime raw title:", title);
  return cleanTitle(title);
}

function getPrimeTypeAndYear(card) {
  const seasonsEl = card.querySelector('[data-testid="seasons-descriptor"]');
  const isTV = !!seasonsEl;
  console.log("Prime isTV:", isTV, "seasons element:", seasonsEl);

  const yearEl = card.querySelector('[data-testid="release-year"]');
  let releaseYear = "";
  if (yearEl) {
    const yearText = yearEl.textContent || "";
    const yearMatch = yearText.match(/\d{4}/);
    releaseYear = yearMatch ? yearMatch[0] : "";
  }

  let runtimeMinutes = 0;
  if (!isTV) {
    const runtimeEl = card.querySelector('[data-testid="runtime"]');
    if (runtimeEl) runtimeMinutes = parseRuntime(runtimeEl.textContent);
  }

  return { isTV, releaseYear, runtimeMinutes };
}

// Prime episode handling functions
function getPrimeSeriesTitle() {
  console.log("Getting Prime series title");

  const titleArtContainer = document.querySelector('[data-testid="title-art"]');
  if (titleArtContainer) {
    const titleImg = titleArtContainer.querySelector("img");
    if (titleImg && titleImg.alt) {
      const seriesTitle = cleanTitle(titleImg.alt);
      console.log("Found series title from title-art image:", seriesTitle);
      return seriesTitle;
    }
  }

  const headerTitle = document.querySelector(
    '[data-testid="detailpage-main"] h1, [data-testid="detailpage-main"] h2'
  );
  if (headerTitle) {
    const seriesTitle = cleanTitle(headerTitle.textContent);
    console.log("Found series title from header:", seriesTitle);
    return seriesTitle;
  }

  console.log("Could not find Prime series title");
  return null;
}

function getPrimeEpisodeDetails(episodeElement) {
  console.log("Getting Prime episode details");

  const episodeTitleDiv = episodeElement.querySelector(
    '[data-automation-id^="ep-title-episode-"]'
  );
  if (!episodeTitleDiv) {
    console.log("No episode title div found");
    return null;
  }

  const seasonEpisodeSpan = episodeTitleDiv.querySelector(
    "span._36qUej span:first-child"
  );
  if (!seasonEpisodeSpan) {
    console.log("No season/episode span found");
    return null;
  }

  const seasonEpisodeText = seasonEpisodeSpan.textContent || "";
  console.log("Season/Episode text:", seasonEpisodeText);

  const match = seasonEpisodeText.match(/S(\d+)\s*E(\d+)/i);
  if (!match) {
    console.log("Could not parse season/episode from:", seasonEpisodeText);
    return null;
  }

  const seasonNumber = parseInt(match[1]);
  const episodeNumber = parseInt(match[2]);

  const episodeNameSpan = episodeTitleDiv.querySelector("span.P1uAb6");
  const episodeName = episodeNameSpan?.textContent || "";

  console.log(
    `Prime episode - Season: ${seasonNumber}, Episode: ${episodeNumber}, Name: ${episodeName}`
  );

  return { seasonNumber, episodeNumber, episodeName };
}

function addRatingsToPrimeEpisode(episodeElement) {
  console.log("Adding ratings to Prime episode");

  if (episodeElement.querySelector(".flick-rate-prime-episode-ratings")) {
    console.log("Ratings already exist for this Prime episode");
    return;
  }

  const seriesTitle = getPrimeSeriesTitle();
  if (!seriesTitle) {
    console.log("Could not get series title for Prime episode");
    return;
  }

  const episodeDetails = getPrimeEpisodeDetails(episodeElement);
  if (!episodeDetails) {
    console.log("Could not get episode details");
    return;
  }

  const { seasonNumber, episodeNumber } = episodeDetails;

  fetchEpisodeRatingsForPrime(
    seriesTitle,
    seasonNumber,
    episodeNumber,
    episodeElement
  );
}

async function fetchEpisodeRatingsForPrime(
  seriesTitle,
  seasonNumber,
  episodeNumber,
  episodeElement
) {
  console.log(
    `Fetching Prime episode ratings for ${seriesTitle} S${seasonNumber}E${episodeNumber}`
  );

  const params = new URLSearchParams({
    t: seriesTitle,
    Season: seasonNumber,
    Episode: episodeNumber,
  });

  const url = `https://flickrate-alpha.vercel.app/api/ratings?${params}`;
  console.log("Prime Episode API URL:", url);

  try {
    const response = await fetch(url);
    const data = await response.json();
    console.log("Prime Episode API response:", data);

    if (data.Response === "False") {
      console.log("No Prime episode data found:", data.Error);
      return;
    }

    const ratings = {
      imdb: data.imdbRating || "N/A",
      metacritic: data.Metascore || "N/A",
      rottenTomatoes:
        data.Ratings?.find((r) => r.Source === "Rotten Tomatoes")?.Value ||
        "N/A",
    };

    console.log("Prime episode ratings:", ratings);

    const ratingsElement = createRatingsElement(ratings, data.imdbID, true);
    ratingsElement.className =
      "flick-rate-ratings flick-rate-prime-episode-ratings";
    ratingsElement.style.marginTop = "8px";
    ratingsElement.style.marginBottom = "8px";

    const metadataSection = episodeElement.querySelector(
      '[data-testid="episode-metadata"]'
    );
    if (metadataSection) {
      metadataSection.appendChild(ratingsElement);
      console.log("Prime episode ratings added after metadata");
    } else {
      const episodeTitleDiv = episodeElement.querySelector(
        '[data-automation-id^="ep-title-episode-"]'
      );
      if (episodeTitleDiv) {
        episodeTitleDiv.appendChild(ratingsElement);
        console.log("Prime episode ratings added to title area");
      } else {
        console.log("Could not find insertion point for Prime episode ratings");
      }
    }
  } catch (e) {
    console.error("Prime Episode API error:", e);
  }
}

function setupPrimeEpisodeObserver() {
  console.log("Setting up Prime episode observer");

  const primeEpisodeObserver = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (
          node.nodeType === 1 &&
          node.matches &&
          (node.matches('[data-testid="episode-list-item"]') ||
            node.matches('li[data-testid="episode-list-item"]'))
        ) {
          console.log("New Prime episode item detected");
          setTimeout(() => {
            addRatingsToPrimeEpisode(node);
          }, 200);
        }
      });
    });
  });

  const detailPageMain = document.querySelector(
    '[data-testid="detailpage-main"]'
  );
  if (detailPageMain) {
    primeEpisodeObserver.observe(detailPageMain, {
      childList: true,
      subtree: true,
    });
    console.log("Prime episode observer attached to detailpage-main");
  } else {
    primeEpisodeObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });
    console.log("Prime episode observer attached to body (fallback)");
  }
}

// ==================== CARD PROCESSING ====================
async function processCard(card, platform) {
  console.log(`Processing ${platform} card`);

  let title,
    options = {};
  if (platform === "netflix") {
    title = getNetflixTitle(card);
    const { isTV, runtimeMinutes } = getNetflixTypeAndRuntime(card);
    options = { isTV, runtimeMinutes };
    console.log(
      `Netflix - Clean Title: ${title}, Type: ${
        isTV ? "TV" : "Movie"
      }, Runtime: ${runtimeMinutes}min`
    );
  } else if (platform === "prime") {
    title = getPrimeTitle(card);
    const { isTV, releaseYear, runtimeMinutes } = getPrimeTypeAndYear(card);
    options = { isTV, releaseYear, runtimeMinutes };
    console.log(
      `Prime - Clean Title: ${title}, Type: ${
        isTV ? "TV" : "Movie"
      }, Year: ${releaseYear}, Runtime: ${runtimeMinutes}min`
    );
  }

  if (!title) {
    console.log("No title found");
    return;
  }

  const movieData = await fetchOMDbData(title, options);
  if (movieData) {
    console.log("Movie data found:", movieData.Title, movieData.Year);
    const ratings = {
      imdb: movieData.imdbRating || "N/A",
      metacritic: movieData.Metascore || "N/A",
      rottenTomatoes:
        movieData.Ratings?.find((r) => r.Source === "Rotten Tomatoes")?.Value ||
        "N/A",
    };

    const ratingsElement = createRatingsElement(ratings, movieData.imdbID);

    if (platform === "netflix") {
      const container = card.querySelector(
        ".previewModal--metadatAndControls-container"
      );
      if (container) {
        container.appendChild(ratingsElement);
        console.log("Ratings added to Netflix container");
      } else {
        console.log("Netflix container not found");
      }
    } else if (platform === "prime") {
      card.appendChild(ratingsElement);
      console.log("Ratings added to Prime card");
    }
  } else {
    console.log("No movie data found");
  }
}

// ==================== OBSERVERS ====================
function setupNetflixEpisodeObserver() {
  console.log("Setting up Netflix episode observer");

  const episodeObserver = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      mutation.addedNodes.forEach((node) => {
        if (
          node.nodeType === 1 &&
          node.matches &&
          node.matches(".titleCardList--container.episode-item")
        ) {
          console.log("New episode card detected");
          setTimeout(() => addRatingsToNetflixEpisode(node), 200);
        }
      });
    });
  });

  const episodeList = document.querySelector(".titleCardList--container");
  if (episodeList) {
    episodeObserver.observe(episodeList.parentElement || document.body, {
      childList: true,
      subtree: true,
    });
  } else {
    episodeObserver.observe(document.body, { childList: true, subtree: true });
  }
}

// Main observer for both platforms
const observer = new MutationObserver((mutations) => {
  const platform = detectPlatform();
  if (!platform) return;

  console.log("Platform detected:", platform);

  mutations.forEach((mutation) => {
    mutation.addedNodes.forEach((node) => {
      if (node.nodeType === 1) {
        if (platform === "netflix" && node.matches(".mini-modal")) {
          console.log("Netflix mini-modal found");
          processCard(node, platform);
        }
        if (
          platform === "prime" &&
          node.matches('[data-testid="standard-mini-details"]')
        ) {
          console.log("Prime mini-details found");
          processCard(node, platform);
        }
      }
    });
  });
});

// ==================== INITIALIZATION ====================
console.log("OTT Ratings Extension loading...");
const platform = detectPlatform();

observer.observe(document.body, { childList: true, subtree: true });

if (platform === "netflix") {
  setTimeout(() => {
    setupNetflixEpisodeObserver();
  }, 1000);

  setTimeout(() => {
    const existingEpisodes = document.querySelectorAll(
      ".titleCardList--container.episode-item"
    );
    console.log(`Found ${existingEpisodes.length} existing episode cards`);
    existingEpisodes.forEach((episode, index) => {
      setTimeout(() => {
        addRatingsToNetflixEpisode(episode);
      }, index * 300);
    });
  }, 2000);
} else if (platform === "prime") {
  setTimeout(() => {
    setupPrimeEpisodeObserver();
    const existingPrimeEpisodes = document.querySelectorAll(
      '[data-testid="episode-list-item"], li[data-testid="episode-list-item"]'
    );
    console.log(
      `Found ${existingPrimeEpisodes.length} existing Prime episode items`
    );
    existingPrimeEpisodes.forEach((episode, index) => {
      setTimeout(() => addRatingsToPrimeEpisode(episode), index * 300);
    });
  }, 1000);
}

console.log("OTT Ratings Extension loaded");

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
