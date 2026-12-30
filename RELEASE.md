# FlickRate 1.1 · Chrome Web Store update

**1.1 submitted for Chrome Web Store review on December 30, 2026.** The [existing store item](https://chromewebstore.google.com/detail/fnkdjokbhodipjkafeaokealjcccabdh) may still show 1.0 until review and publication. The lightweight API has been deployed and smoke tested on the existing endpoint.

## Submission package

| Field | Value |
|---|---|
| Store upload | `FlickRate-1.1.zip` only, 31,120 bytes, manifest at ZIP root |
| SHA256 | `f9bd3772ecb12e2fb98d11e2672fb4feac8c6ed743e7bcaa400adcda7e806ca5` |
| Manifest version | MV3, extension 1.1, previously 1.0 |
| Store name | FlickRate — IMDb Ratings on Netflix & Prime Video |
| Summary | See available IMDb, Rotten Tomatoes and Metacritic ratings on Netflix and Prime Video, or search IMDb when a score is missing. |
| Language and support | English · admin@presdinworks.in · https://presdinworks.in/flick-rate |
| Policy destination | [Privacy policy](https://presdinworks.in/flick-rate-privacy) · [Terms of Service](https://presdinworks.in/flick-rate-terms) |
| Assets | 128 × 128 PNG icon and 440 × 280 promo JPEG. Retain accurate existing listing screenshots. Verify at least one current, account-free capture at 1280 × 800 or 640 × 400 before submission. |

The exact script, stylesheet and icon bytes match the owner-tested hover-4 archive. Only manifest metadata and access changed. Do not submit a diagnostic, source patch, API archive or the workspace itself.

## Store description

See available ratings while you browse Netflix and Prime Video. FlickRate adds a compact row to supported previews, title details and episode lists. Compare IMDb, Rotten Tomatoes and Metacritic scores without leaving the page.

Select an IMDb score to open the matching title. If a score is missing, a match is uncertain or the ratings service is unavailable, select Search ↗ to look up the title on IMDb in a new tab.

FlickRate checks title details such as release year, type and episode number to distinguish similarly named movies and shows. Coverage varies by page and catalog. Supported sites are netflix.com and primevideo.com.

A lookup can start when a preview or episode list appears, before you play anything. FlickRate sends title details to its ratings service on Vercel, which checks OMDb. Recent results stay in page memory. Following an IMDb link sends the title ID or search terms to IMDb.

Ratings data via OMDb (https://www.omdbapi.com/). FlickRate is an independent extension.

## What’s new in 1.1

- Open IMDb Search from the small Netflix hover preview and expanded details.
- See a compact loading indicator while ratings are retrieved.
- Get more precise matches for remakes, movies and series with the same name, and individual episodes.
- Reuse recent results and retry temporary errors after a short delay.

## Privacy practices and review notes

**Single purpose.** Show ratings for titles on Netflix and Prime Video, with an IMDb link for the title or a search when no score can be verified.

**Site access justification.** FlickRate reads title metadata on HTTPS Netflix and Prime Video pages and places ratings beside that content. The script starts early to handle clicks on its own links when a preview is rebuilt. It also observes newly displayed cards and episodes. It does not need access to unrelated pages.

**Remote code.** No. All JavaScript and CSS ship in the ZIP. The ratings endpoint returns JSON. The worker validates messages from top-level Netflix tabs and builds IMDb destinations itself. It does not read other tabs.

**Data handling.** Disclose website content including titles, years, type, IDs and episode coordinates. Lookups reveal browsed titles and the requesting origin. Review the dashboard’s browsing activity, web history and network data definitions against this flow and provider logs. The extension uses the page URL locally, does not upload the full streaming URL and does not request Chrome browsing history. Avoid a blanket no-collection declaration. Confirm all certifications against actual practice before signing. See [Chrome privacy disclosures](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy) and [user data guidance](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq).

**Reviewer instructions.** Use Chrome 120 or newer with access to Netflix or Prime Video. No separate FlickRate account is required. Refresh the streaming page after installation. Hover a title and wait for the ratings row. A score opens the matching IMDb page. When Search appears, click once or use Tab and Enter. On Netflix check the small hover card as well as expanded details. Open a series and inspect a numbered episode. Do not include personal credentials in the listing or archive.

## Release order and remaining decisions

1. **Provider and listing review.** The public [privacy policy](https://presdinworks.in/flick-rate-privacy) and [terms](https://presdinworks.in/flick-rate-terms) are live. The OMDb free plan is in use; confirm quota, permission for public distribution, attribution and third-party marks. [OMDb’s key page](https://www.omdbapi.com/apikey.aspx) lists CC BY-NC 4.0 and its [terms](https://www.omdbapi.com/legal.htm) restrict use of contributions. Account rights and provider retention are not independently verified.
2. **Backend.** The standalone replacement is live at `https://flickrate-alpha.vercel.app/api/ratings`. Direct hosted smoke tests passed movie, series and episode lookups, legacy and current aliases, invalid queries, OPTIONS and HEAD. Unsupported POST returns HTTP 405. Valid lookup responses have CORS and no-store headers. The prior deployment is retained for rollback; avoid changing the public endpoint.
3. **Extension verification.** The owner confirmed the Netflix hover Search fix on hover-4; expanded details and Prime Search worked in earlier live checks. All eight packaged runtime files match the source. 134 offline Node tests and 12 focused offline browser cases passed during packaging. Final real-site verification remains advisable before rollout.
4. **Store review.** The owner confirmed submission; wait for the review result and verify actual public version before announcing availability. If accepted, check installed version, scores and links on both sites, errors and user feedback. Roll back only after verifying the intended replacement is compatible.

| Hosted probe | Expected result |
|---|---|
| GET `?t=Dune&y=2021&type=movie` | `tt1160419` |
| GET `?i=tt1160419` and `?imdbID=tt1160419` | Same film |
| GET `?s=Sherlock&y=2010&type=series` | Search array including `tt1475582` |
| GET `?search=Dune&year=2021&type=movie&page=1` | Search array and total results |
| GET `?i=tt1475582&Season=1&Episode=1` and `?imdbID=tt1475582&season=1&episode=1` | Episode `tt1665071`, S1E1 |
| Invalid ID or conflicting years | Sanitized 400 |
| OPTIONS, HEAD and POST | 204, GET status and headers without a body, 405 |
| GET response headers | CORS allows the streaming origins and caching is disabled |
