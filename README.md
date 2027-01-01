# Lofi & The Flurry

Lead Lofi and the Mini Yetis through a snowy valley. Play the kalimba, rescue friends and restore water to the village.

[Play online](https://lofi-before-the-thaw.vercel.app/)

## Local development

Use Node.js 24 and npm. From the repository root run

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:8338/ after the server starts. Set LOFI_PORT to change the port. The first build also generates lower-resolution model textures for lighter graphics settings.

## Checks and builds

- `npm test` checks music playback logic, audio keys and environmental sound behavior.
- `npm run build` bundles the game and launcher, copies assets and generates the engine file manifest.
- `npm start` serves an existing build locally with the SQLite leaderboard.

The launcher requires the engine modules installed by npm. The .dist directory alone is not a standalone website. Some internal project and scene filenames retain their legacy identifiers for engine compatibility.
