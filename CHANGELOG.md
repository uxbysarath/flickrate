# Changelog

Record each meaningful change when working on this project. Append a dated entry with the change, reason or decision, verification performed (or not run), and release/deployment status. Keep entries factual; do not record private user data, credentials, or secrets.

## 2026-12-30 — Baseline checkpoint

- Released a 1.1 source candidate with improved movie, series and episode matching, IMDb Search fallback, stable Netflix click handling, loading state and bounded in-page cache.
- Migrated the ratings API to a standalone dependency-free Vercel function, keeping the production endpoint.
- Prepared and submitted the 1.1 Chrome Web Store package for review; published updated public policy and terms on Presdin Works.

**Verification/status:** All eight extension files and three API source files matched the verified archives. 134 automated Node tests passed, and live movie, series and episode API requests passed after the GitHub main deployment. Store review is pending. The older local checkout is deliberately preserved.
