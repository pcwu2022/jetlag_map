# Jet Lag Timeline Map

A static, map-first timeline explorer for Jet Lag-style player location data. It uses Vite, TypeScript, and MapLibre GL JS.

## Local development

```powershell
npm install
npm run validate
npm run dev
```

Open the URL printed by Vite. The repository currently includes one clearly labeled fictional demo season; it is not factual Jet Lag data.

## Data

The season table of contents is `public/data/seasons/index.json`. Each entry points to a season file in the same directory.

To add a season:

1. Add a JSON file such as `public/data/seasons/s02.json`.
2. Add its index entry to `public/data/seasons/index.json`.
3. Add local portraits under `public/images/players/`.
4. Run `npm run validate`.
5. Commit and push.

Event timestamps use ISO 8601 strings with an explicit `Z` or UTC offset. Coordinates use `[longitude, latitude]`. Players stay at their latest event location until another event applies to them.

## Build and deployment

```powershell
npm run validate
npm run build
npm run preview
```

The Vite base is configured for the `jetlag_map` GitHub Pages project path. If the repository name changes, update `base` in `vite.config.ts`.

The included GitHub Actions workflow validates and builds on pushes to `main`, then deploys `dist` with GitHub Pages. In repository settings, set Pages → Source to **GitHub Actions**.
