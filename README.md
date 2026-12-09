# FlickRate

IMDb, Rotten Tomatoes and Metacritic ratings on Netflix and Prime Video, so you can decide what to watch without opening another tab.

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/fnkdjokbhodipjkafeaokealjcccabdh) · [Product page](https://presdinworks.in/flick-rate) · [Privacy policy](Privacy%20Policy.md)

This repository has both halves of the product:

| Folder | What it is |
| --- | --- |
| [`extension/`](extension) | The Chrome extension (Manifest V3). Detects titles on Netflix and Prime Video and shows their ratings. |
| [`app/api/ratings/`](app/api/ratings/route.ts) | The ratings API (Next.js route, deployed on Vercel). A thin proxy in front of OMDb. |

## How it works

1. A content script (`extension/content.js`) runs on `netflix.com` and `primevideo.com`. It watches the page for title cards and episode rows and reads the title, plus the year, season or episode number where available.
2. It calls the ratings API with that title.
3. The API looks the title up on [OMDb](https://www.omdbapi.com/) using a key kept in a server environment variable, and returns the JSON.
4. The extension injects an IMDb / Rotten Tomatoes / Metacritic row into the page. The IMDb score links to the title's IMDb page.

It works for movies, series and individual episodes.

### Extension permissions

- `storage`
- Host access to the ratings API only
- Content scripts on `*.netflix.com` and `*.primevideo.com` only

### Privacy

To look up a rating, the extension sends the title you are viewing (and the year, season or episode where relevant) to the ratings API. It does not read your account or your viewing history. See the [privacy policy](Privacy%20Policy.md).

## Run it locally

**The extension**

1. Clone this repository.
2. Open `chrome://extensions` and turn on Developer mode.
3. Choose **Load unpacked** and select the `extension/` folder.
4. Open Netflix or Prime Video and hover a title.

By default it calls the hosted API. To point it at your own, change the URL in `extension/content.js` and `host_permissions` in `extension/manifest.json`.

**The API**

```bash
npm install
echo "OMDB_KEY=your_omdb_key" > .env.local
npm run dev
```

Then try `http://localhost:3000/api/ratings?t=Inception&type=movie`. You need your own free OMDb key.

## Status

Version 1.0. Built and maintained by [Presdin Works](https://presdinworks.in).

## License

MIT. See [LICENSE](LICENSE).
