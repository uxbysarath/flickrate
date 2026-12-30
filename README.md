# FlickRate

IMDb, Rotten Tomatoes and Metacritic ratings on Netflix and Prime Video, so you can decide what to watch without opening another tab.

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/fnkdjokbhodipjkafeaokealjcccabdh) · [Product page](https://presdinworks.in/flick-rate) · [Privacy policy](https://presdinworks.in/flick-rate-privacy) · [Terms of Service](https://presdinworks.in/flick-rate-terms)

This repository has both halves of the product:

| Folder | What it is |
| --- | --- |
| [`extension/`](extension) | The Chrome extension (Manifest V3). Detects titles on Netflix and Prime Video and shows their ratings. |
| [`api/ratings.mjs`](api/ratings.mjs) | Standalone Vercel Node.js function that validates requests and proxies OMDb. |

## How it works

The extension reads supported previews and episode rows. It verifies complete search results against IMDb details before showing a score. A missing score, uncertain match or lookup error links to IMDb Search. Availability varies by title and page.

Nested Netflix previews share one ratings row. The title-bearing preview owns Search even if Netflix replaces its metadata area. If the preview rebuilds during a press, FlickRate checks the Search link under the pointer on release. The replacement must be a current FlickRate link in the same captured area with the same search text. A different search or a copied link cancels the gesture.

Netflix Search uses the extension service worker to create a tab. It accepts a search term or title ID only from this extension on a top-level Netflix page and builds its own IMDb destination. Prime uses native links. The worker requires no new permissions.

### Permissions

- HTTPS content scripts on `*.netflix.com` and `*.primevideo.com` only.
- No storage, tabs or separate API host permission. Content scripts fetch public ratings through CORS.

### Privacy

Lookups can start when a preview or episode list appears. The Vercel API forwards title, year, type, IMDb ID, page or episode coordinates as needed to [OMDb](https://www.omdbapi.com/). Runtime and episode name comparisons stay in the browser. IMDb searches can include episode names. Results are cached in page memory for up to 30 minutes of reuse. See the [privacy policy](Privacy%20Policy.md) for retention and third parties.

## Run it locally

**The extension**

1. Use Chrome 120 or newer and clone this repository.
2. Open `chrome://extensions` and turn on Developer mode.
3. Choose **Load unpacked** and select the `extension/` folder.
4. Open Netflix or Prime Video and hover a title.

For live checks, run only one copy of FlickRate. After a manifest or script change, reload the unpacked extension and refresh the streaming tabs. Existing tabs can still contain the previous scripts.

By default it calls the hosted API. To point it at your own, change the URL in `extension/ratings.js` and allow the streaming origins via CORS.

**The API**

The client URL stays `https://flickrate-alpha.vercel.app/api/ratings`. The server reads `OMDB_KEY` at request time. Never put that value in the extension, a URL sent to FlickRate, or a test fixture. The function uses only Node’s built-in web APIs. There is no root install or framework build.

- GET accepts one of `title/t`, `search/s` or `imdbID/i`. Optional fields include `year/y`, `type`, search `page`, `Season/season` and `Episode/episode`. An episode requires a season. Search results retain the OMDb `Search` array.
- OPTIONS returns 204, HEAD uses GET status and headers without a body, and other standard methods return 405.
- Invalid queries return 400. Missing configuration returns 503. Quota errors return 429. Upstream errors, including the six-second timeout, return 502. Catalog misses keep the 200 response with `Response: "False"`.
- See [release checks](RELEASE.md#release-order-and-remaining-decisions) for the Vercel settings and rollback procedure.

## Local tests

Use Node 24. To run the API and integration tests offline with no installation, run `node --test tests/*.test.mjs`. All upstream calls are mocked. For a differential run set `FLICKRATE_BASELINE` to the absolute path of the trusted, reviewed 1.1 `app/api/ratings/route.ts` and run `node --test tests/standalone.test.mjs`.

For extension fixtures, reuse an existing matching `tests/node_modules` via `NODE_PATH` or install only the test dependencies with `npm ci --prefix tests --ignore-scripts --no-audit`. Run `node --test tests/*.test.cjs tests/*.test.mjs`.

For the browser tests, install the matching Chromium binary once with `tests/node_modules/.bin/playwright-core install chromium`, then run `node --test tests/activation.browser.cjs`. The suite uses a disposable profile with this extension alone. It intercepts site, ratings API and IMDb requests with fixtures and checks native mouse and keyboard navigation.

To run the same offline checks with an installed copy of Brave on macOS, use the command below. It creates a temporary profile and leaves signed-in windows alone.

```sh
FLICKRATE_BRAVE_PATH="/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" \
  node --test --test-isolation=none tests/activation.browser.cjs
```

These checks verify the extension against simulated site behavior. Live QA still requires a separate check of the current Netflix and Prime Video pages.

## Status

Version 1.1 was submitted for Chrome Web Store review on December 30, 2026. It is not necessarily published yet. The lightweight ratings API is live on the existing production endpoint. Built and maintained by [Presdin Works](https://presdinworks.in).

## License

MIT. See [LICENSE](LICENSE).
