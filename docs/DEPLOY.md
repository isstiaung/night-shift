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

Cloudflare builds and publishes the **`deploy`** branch of
`isstiaung/night-shift` to https://nightshift.isstiaung.me.

- Work lands on `main`. Nothing on `main` is public.
- To release: `git push origin main:deploy`.

Cloudflare settings (Workers & Pages → the project → Settings → Build):

| Setting | Value |
| --- | --- |
| Production branch | `deploy` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

`wrangler.jsonc` in the repo tells Cloudflare to serve the built `dist/` folder as
static files. It must stay: without it, Cloudflare tries to set the project up
automatically and the build fails with "Cannot modify Vite config".

To check a deploy locally without publishing: `npm run build && npx wrangler deploy --dry-run`.

## Other hosts

`dist/` is plain static files, so it also runs anywhere else: Netlify (build
`npm run build`, publish `dist`), GitHub Pages, or any web server. Asset paths are
relative, so a sub-folder works.

## Before a public launch

- **Map tiles.** The globe loads tiles from OpenFreeMap's free public service.
  That is fine for sharing with friends. For real traffic, self-host the tiles or
  move to a paid provider; the style URL is one constant at the top of
  `src/map.ts`.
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
