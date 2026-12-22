# BVR Funds — Frontend

Plain HTML/JS frontend for BVR Funds (bvrfunds.top). Backend: repo `bvrfunds-dev-backend`.

**Version v1.0 — 22 Dec 2026** (tag `v1.0`; the 19 Dec snapshot is `v0.9`). See the backend README for what v1.0 includes.

- Run locally: `python3 -m http.server 8080`, then open http://localhost:8080 (backend on port 5050).
- Deploy: `cd /var/www/bvrfunds-frontend && git pull origin main` (no restart needed).
- Every changed JS file gets its `?v=` bumped in `index.html`.
