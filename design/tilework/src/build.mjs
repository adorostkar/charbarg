// Builds ../index.html from index.src.html with the fonts embedded as base64,
// and ../phone-preview.html: the same page inside a phone-size frame.
// Run: node design/tilework/src/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const b64 = (name) => readFileSync(join(here, 'fonts', name)).toString('base64');

const fonts = `
@font-face{font-family:"ROYALE";font-weight:600;font-style:normal;font-display:block;src:url(data:font/otf;base64,${b64('ROYALE-Semibold.otf')}) format("opentype")}
@font-face{font-family:"Vazirmatn";font-weight:100 900;font-style:normal;font-display:block;src:url(data:font/woff2;base64,${b64('Vazirmatn-wght.woff2')}) format("woff2")}
`;

// Table art: six light masks made by make-art.py from the originals in art/.
const ARTS = { hokm: 'hokm', shelem: 'shelem', spades: 'spades', poker: 'poker', charbarg: 'charbarg', 21: 'twenty-one' };
const art = ':root{' + Object.entries(ARTS).map(([key, file]) =>
  `--art-${key}:url(data:image/webp;base64,${readFileSync(join(here, 'art', 'mask', file + '.webp')).toString('base64')})`).join(';') + '}';
const artMarker = /\/\*@@ART@@[^*]*\*\//;
const embed = (html) => {
  if (!marker.test(html) || !artMarker.test(html)) throw new Error('font or art marker not found');
  return html
    .replace(marker, () => '/* Fonts: ROYALE (headings), Vazirmatn (small text and Persian, SIL OFL 1.1) */' + fonts)
    .replace(artMarker, () => '/* Table art masks, one per game */\n' + art);
};

const marker = /\/\*@@FONTS@@[^*]*\*\//;
const src = readFileSync(join(here, 'index.src.html'), 'utf8');

const out = embed(src);
writeFileSync(join(here, '..', 'index.html'), out);
console.log('index.html written:', (out.length / 1024).toFixed(0) + ' KB');

// Phone preview: the same page in a 390 x 844 box in the middle of the window, so the
// phone layout shows in a window of any width. The page stays in the top document
// (no frame), so the browser's element picker can reach every part of it.
// Only the rules that look at the window are re-pointed at the box:
//   @media (min-width:900px)  ->  @container (min-width:900px)   (never true at 390)
//   vw / vh / dvh             ->  cqw / cqh                      (1% of the box)
const W = 390;
const H = 'min(844px,100vh - 24px)';
const LEFT = `calc(50vw - ${W / 2}px)`;
const TOP = `calc((100vh - ${H})/2)`;
const once = (text, find, put) => {
  const parts = text.split(find);
  if (parts.length !== 2) throw new Error(`phone preview: expected one "${find}", found ${parts.length - 1}`);
  return parts.join(put);
};
const css0 = src.indexOf('<style>'), css1 = src.indexOf('</style>');
let css = src.slice(css0, css1);
const units = css.match(/\d(?:dvh|vh|vw)\b/g) || [];
if (units.length !== 16) throw new Error(`phone preview: expected 16 viewport lengths, found ${units.length}. Check them and update this number.`);
css = css.replace(/(\d)(?:dvh|vh)\b/g, '$1cqh').replace(/(\d)vw\b/g, '$1cqw');
css = once(css, '@media (min-width:900px){', '@container (min-width:900px){');
css += `
/* ---- phone preview only ---- */
html,body{height:100%}
body{overflow:hidden;background:#d9d2c1}
#phone{position:fixed;left:${LEFT};top:${TOP};width:${W}px;height:${H};overflow:hidden;container-type:size;contain:layout;background:var(--gach);outline:1px solid var(--lajvard-d)}
#phone-scroll{height:100%;overflow-x:hidden;overflow-y:auto}
#sheet{inset:auto auto ${TOP} ${LEFT};margin:0;width:${W}px;max-width:${W}px;max-height:calc(${H}*.88)}
#sheet::backdrop{inset:auto;left:${LEFT};top:${TOP};width:${W}px;height:${H}}
`;
let page = src.slice(0, css0) + css + src.slice(css1);
page = once(page, '<body>', '<body>\n<div id="phone"><div id="phone-scroll">');
page = once(page, '<div id="toast" class="toast" role="status"></div>', '<div id="toast" class="toast" role="status"></div>\n</div></div>');
page = once(page, '<title>Charbarg · Tilework mockup</title>', '<title>Charbarg · Tilework · phone preview</title>');
const preview = embed(page);
writeFileSync(join(here, '..', 'phone-preview.html'), preview);
console.log('phone-preview.html written:', (preview.length / 1024).toFixed(0) + ' KB');
