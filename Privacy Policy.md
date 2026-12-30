# FlickRate privacy policy

Presdin Works LLC provides FlickRate for Netflix and Prime Video. This policy covers the Chrome extension and its ratings service.

## When a lookup happens

FlickRate reads visible title details from supported previews, title pages and episode lists to show ratings. A lookup can start as a page loads or a preview appears, even if you never press Play. A lookup can therefore reveal a title you browsed. It does not establish that you watched it.

## Data sent and received

- **Ratings service.** The extension sends the title or search text, release year, movie or series type, IMDb ID, results page and season or episode numbers as needed to `flickrate-alpha.vercel.app`, hosted on Vercel. Vercel receives standard connection information such as your IP address, the requesting site’s origin and the request path and query. The service sends the relevant lookup parameters to [OMDb](https://www.omdbapi.com/) and returns ratings and title metadata to your browser.
- **Matching in version 1.1.** FlickRate compares runtime and episode names in your browser. It uses the current page address locally to detect navigation. Ratings requests omit cookies and the referring page URL. FlickRate does not request your streaming credentials, account profile or watch history.
- **Links you choose.** Following a score opens the corresponding IMDb title. In version 1.1, selecting Search opens IMDb with the title and, when available, year and episode name. IMDb receives the resulting request directly. Its own privacy practices apply. A new tab can appear in your browser history.

## Use, storage and choices

FlickRate uses lookup information to identify titles and display ratings. The extension does not sell this information, use it for advertising, or add analytics or tracking identifiers.

Version 1.1 holds up to 200 lookup entries in page memory. It can reuse verified results for 30 minutes, misses for one minute and errors normally for ten seconds. A rate limit can pause requests for a minute. Expired entries are removed on a subsequent lookup. Closing or reloading the page clears the in-memory cache. The extension does not write these records to persistent extension storage. Version 1.0 can also show lookup details in the local developer console.

The version 1.1 ratings function does not write a database or log titles in its application code. Hosting and ratings providers may keep request records under their own policies. The browser cache times above do not describe their retention periods.

To stop further lookups, disable or remove FlickRate in Chrome and refresh open streaming tabs. For privacy questions or requests, contact [Presdin Works](mailto:admin@presdinworks.in). Please omit passwords and streaming account details.
