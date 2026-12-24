# Putting it online

The game is a folder of static files. There is no server, database or secret, so
any static host works. Share links and reply links only work for other people
once it is hosted.

## Build

```bash
npm install
npm run build
```

The result is `dist/`. Asset paths are relative (`base: './'` in
`vite.config.ts`), so it runs at a domain root or in a sub-folder unchanged.

## How this project is deployed

The site at https://nightshift.isstiaung.me is a Cloudflare Worker named
`night-shift` that serves the built `dist/` folder as static files. It is
published from the maintainer's machine with Wrangler. Pushing to GitHub does not
publish anything: Cloudflare is not connected to the repository.

- Work reaches `main` through a pull request whose `build` check has passed; GitHub refuses a
  direct push. Merging changes nothing on the live site.
- To release, from the repo root:

  ```bash
  npm run build
  npx wrangler deploy
  ```

  The first time on a machine, run `npx wrangler login` first.
- To check a release without publishing: `npm run build && npx wrangler deploy --dry-run`.
- The voice recordings are not part of a release. They are served from the R2 bucket
  `night-shift-voice` at `voice.nightshift.isstiaung.me`, and go online with
  `node tools/voices/upload.mjs` (see `tools/voices/README.md`). The map is the same: bucket
  `night-shift-map`, put online with `tools/map/publish.sh` (see `tools/map/README.md`).

`wrangler.jsonc` sets the Worker's name and the folder to serve. Keep `name` as
`night-shift`, or Wrangler creates a new Worker instead of updating this one. The
custom domain is attached in the Cloudflare dashboard, not in `wrangler.jsonc`, so a
deploy leaves it alone. The site has no bindings, secrets or variables; anything
added in the dashboard but missing from `wrangler.jsonc` would be removed by the
next deploy.

Do not paste the output of `wrangler whoami` or Cloudflare dashboard links into
commits or issues: they contain the account ID.

## Other hosts

`dist/` is plain static files, so it also runs anywhere else: Netlify (build
`npm run build`, publish `dist`), GitHub Pages, or any web server. Asset paths are
relative, so a sub-folder works.

## Before a public launch

- **The map** is served from the R2 bucket `night-shift-map` at `map.nightshift.isstiaung.me`,
  which only answers pages on this site's address and local development. On another address, make
  your own copy (`tools/map/README.md`) and point `public/map-style.json` at it.
- **Fonts** load from Google Fonts. Self-host them if you want no third-party
  requests.
- **HTTPS.** Copying links to the clipboard needs a secure page. Every host above
  provides it. Without it the game falls back to showing the link to copy by hand.
- **Changing the address later.** Progress is stored per site address. Moving to
  a new domain starts players from scratch, and links copied from the old address
  point at the old address. The address is also written into `index.html`
  (canonical link, link-preview tags), `public/robots.txt` and
  `public/sitemap.xml`; change all of them together.
- **Changing the station list.** Share links refer to stations by short id.
  Removing a station from `STATIONS` in `src/story.ts` breaks existing links that
  use it; add and rename freely, but do not delete.
