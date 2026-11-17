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

## Hosts

Any of these serve `dist/` as-is:

| Host | How |
| --- | --- |
| Cloudflare Pages | Connect the repository. Build command `npm run build`, output directory `dist`. Or `npx wrangler pages deploy dist`. |
| Netlify | Build command `npm run build`, publish directory `dist`. Or drag the `dist` folder onto the dashboard. |
| GitHub Pages | Publish `dist/` with a Pages workflow. Works under `/<repo>/` because paths are relative. |
| Any web server | Copy `dist/` to it. |

No rewrite rules are needed: there is one page, and links use the `#fragment`.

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
  point at the old address.
- **Changing the station list.** Share links refer to stations by short id.
  Removing a station from `STATIONS` in `src/story.ts` breaks existing links that
  use it; add and rename freely, but do not delete.
