# Charbarg web app

This is the website of Charbarg. It is built with React, TypeScript and Vite.

The design is in `design/tilework/`. `DESIGN.md` there states the rules.

## Run it

Run these in the repo root.

```sh
npm install
npm run dev -w @charbarg/web
```

Then open the address that Vite prints.

## Check it

```sh
npm test
npm run typecheck
npm run lint
npm run build
```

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
