# Word & Prayer Content (`wnp`)

Public static content repository for the Word & Prayer app. Published to GitHub Pages at:

```
https://imthor.github.io/wnp/v1/manifest.json
```

## Structure

- `content/months/YYYY-MM.json` — monthly source-of-truth files for devotional entries.
- `schema/v1.md` — v1 manifest and monthly pack JSON schema contract.
- `scripts/build-content-packs.mjs` — validates `content/months/*.json` and generates `dist/v1/manifest.json` and `dist/v1/months/YYYY-MM.json`.
- `.github/workflows/publish-content.yml` — builds and deploys `dist/` to GitHub Pages on pushes to `main`.

## Updating content

1. Edit or add a monthly file in `content/months/YYYY-MM.json`.
2. Validate and build locally:
   ```sh
   npm run build
   ```
3. Commit and push to `main`. GitHub Actions will rebuild and publish to GitHub Pages automatically.

## One-time GitHub setup

In this repository on GitHub, enable **Settings → Pages → Source: GitHub Actions**.

## Local testing with the Expo app

```sh
npm run build
npm run serve
```

Then start Expo in the app repo with:

```sh
EXPO_PUBLIC_CONTENT_BASE_URL=http://10.0.2.2:8080/v1 npm start
```
