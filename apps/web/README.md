# Charbarg web app

This is the website of Charbarg. It is built with React, TypeScript and Vite.

The design is in `design/tilework/`. `DESIGN.md` there states the rules.

## Run it

Run these in the repo root.

```sh
npm install
npm run cli -w @charbarg/server -- create-admin --email you@example.com --name "Your name"
npm run dev
```

- `create-admin` is needed once. It makes the first account, the admin.
  Everyone else joins by invite.
- `npm run dev` starts the server and the web app together. Open
  `http://localhost:5173` and sign in.
- The pages come from Vite. Vite passes everything under `/api` on to the
  server, so the browser sees one site, as it will behind nginx.
- Set `PORT` (server, 3000) or `WEB_PORT` (pages, 5173) for other ports.

To run only the web app, with no server: `npm run dev -w @charbarg/web`.
The gallery and the sample pages work that way.

### Mail in development

With no mailer set, the server sends no mail. It writes each mail to a
file in `apps/server/data/mail/`. To follow an invite or to set a new
password, open the newest file there and open the link in it:

```sh
ls -t apps/server/data/mail | head -1
```

The link starts with the address of the pages (`http://localhost:5173`).

## The pages

| Address      | Page                               |
| ------------ | ---------------------------------- |
| `/`          | The lobby.                         |
| `/stats`     | The stats and leaderboard page.    |
| `/tables/t1` | The Hokm table.                    |
| `/gallery`   | Every component in every state.    |
| `/phone/...` | Any of these in the phone preview. |

The pages show sample data for now. The site is not wired to the server yet.

- The screens are in `src/screens/`. A screen takes all it shows as props
  and sends all the person does out through callbacks. It does not know
  where the data comes from.
- The props have the shapes of `@charbarg/protocol` (`TableInfo`, `Me`,
  `SiteInfo`, `CreateTableRequest`, the `game` message) and of
  `@charbarg/engine` (`HokmView`, `HokmAction`). Who owes whom and the
  stats are not in the protocol yet. Their shapes are in
  `src/screens/lobby/lobby.ts` and `src/screens/stats/stats.ts`.
- The sample data is in `src/sample/`. `SampleSite.tsx` feeds the screens.
  To wire the site to the server, replace that file.
- The sample Hokm table runs the real rules of the engine in the browser,
  with the engine's bot for the other three seats.

## Check it

```sh
npm test
npm run typecheck
npm run lint
npm run build
```

## Check it in a real browser

These checks use Playwright. They are not part of `npm test`.
Get the browser once:

```sh
npx playwright install chromium
```

Then, in the repo root:

```sh
npm run e2e -w @charbarg/web
npm run shots -w @charbarg/web
```

- `e2e` runs a few light checks: the pages open with no errors, the
  language switch, the phone and desktop layout, the phone preview,
  keyboard use and focus marks, reduced motion, and one card played at
  the Hokm table.
- `shots` saves a picture of every page in `apps/web/shots/`, at phone and
  desktop size, in English and in Persian. Use them to compare with the
  mockup. The pictures are not compared with anything and are not in git.

Both start the dev server on port 5199. Set `WEB_E2E_PORT` for another port.
The checks are in `e2e/`.

## The gallery

`/gallery` shows every component of the design system in every state.
Use it to compare with the mockup in `design/tilework/index.html`.
The language button at its top switches between English and Persian.
`?lang=fa` or `?lang=en` in any address sets the language too.

The components are in `src/ui/`. Each one has its styles beside it, and
`src/styles/index.css` lists all style files in one fixed order.

## The phone preview

Some browsers cannot be made narrow, for example the one built into an
editor. For them, every page also has an address that starts with `/phone`:

- `/gallery` is the gallery in the whole window.
- `/phone/gallery` is the same page in a box of 390 by 844 px, with the
  real phone layout.

The page is not in a frame. It is in the same document, so the element
picker of the browser reaches every part of it.

How it works:

- The layout (phone or desktop) is a class on a wrapper: `is-phone` or
  `is-desktop`. `LayoutProvider` sets it from the window width, with one
  breakpoint at 900 px. Desktop styles are written as
  `:where(.is-desktop) .name { ... }`. Do not use `@media (min-width: ...)`.
- Sizes that follow the window use `var(--vw)`, `var(--vh)` and
  `var(--dvh)`: 1 % of the width and of the height. Do not use `vw`, `vh`
  or `dvh` directly.
- The preview forces the phone layout and points these three at its box.

The preview is a tool for review. It is not part of the design.

## The browser tab icon

The icon is the four-leaf mark of the site on a lapis tile. The files are
in `public/`: `favicon.svg`, a 32 px PNG for browsers that do not show SVG
icons, and a 180 px PNG for the home screen of a phone.

## Fonts and table art

The fonts and the table art come from `design/tilework/src/`.

- `Vazirmatn-wght.woff2` is a plain copy. Its licence is in `Vazirmatn-OFL.txt`.
- `ROYALE-Semibold.caps.woff2` is a smaller copy of `ROYALE-Semibold.otf`.
  The site uses ROYALE only in capitals, so this file holds only capitals,
  digits and marks, and it is packed as WOFF2. This takes it from 175 KB
  to 19 KB. It was made with:

  ```sh
  pyftsubset ROYALE-Semibold.otf --unicodes="U+0020-005F,U+2019" \
    --layout-features=kern --flavor=woff2 \
    --output-file=ROYALE-Semibold.caps.woff2
  ```

- The six files in `src/assets/art/` are plain copies of the masks in
  `design/tilework/src/art/mask/`.
