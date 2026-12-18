// Renders every Android launcher icon from assets/icon-source.svg.
// Run with `npm run icons` after editing the SVG, then rebuild the app.
//
//   mipmap-*/ic_launcher.png            the whole tile (launchers that ignore adaptive icons)
//   mipmap-*/ic_launcher_round.png      the same, for launchers that ask for a round one
//   mipmap-*/ic_launcher_foreground.png adaptive foreground: #mark alone (Android 8+), also
//                                       the Android 12+ splash icon
//   mipmap-*/ic_launcher_monochrome.png themed icon: #mark in white (Android 13+)
//
// The adaptive background is drawable/ic_launcher_background.xml, the same
// gradient as #backdrop. public/favicon.svg is a copy of the source.

import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = new URL('../', import.meta.url);
const res = new URL('android/app/src/main/res/', root);
const sourceFile = new URL('assets/icon-source.svg', root);
const source = await readFile(sourceFile, 'utf8');

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
// Drawn on the 108-unit adaptive-icon grid. Launchers mask the foreground to
// its central 72dp and only a 66dp circle is sure to show, so the trail
// (which runs corner to corner) is drawn smaller than the tile.
const GRID = 108;
const ADAPTIVE_SCALE = 0.78;

// #mark holds groups of its own: take everything up to the group that closes it.
const mark = source.match(/<g id="mark">[\s\S]*<\/g>\s*(?=<\/svg>)/)?.[0];
if (!mark) throw new Error('assets/icon-source.svg must end with a <g id="mark"> group');

// Themed icons are one colour, drawn from alpha: the dotted trail goes faint.
const monochromeMark = mark
  .replace(/stroke-opacity="[\d.]+"/g, 'stroke-opacity="0.45"')
  .replace(/(fill|stroke)="#[0-9a-fA-F]{3,8}"/g, '$1="#ffffff"');

const adaptive = (body, px) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${GRID} ${GRID}">` +
  `<g transform="translate(54 54) scale(${ADAPTIVE_SCALE}) translate(-54 -54)">${body}</g></svg>`;

const sized = (px) => source.replace(/width="\d+" height="\d+"/, `width="${px}" height="${px}"`);

const render = (svg, file) => sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(fileURLToPath(file));

for (const [name, density] of Object.entries(DENSITIES)) {
  const dir = new URL(`mipmap-${name}/`, res);
  await mkdir(dir, { recursive: true });
  const legacyPx = Math.round(48 * density);
  const adaptivePx = Math.round(GRID * density);
  await render(sized(legacyPx), new URL('ic_launcher.png', dir));
  await render(sized(legacyPx), new URL('ic_launcher_round.png', dir));
  await render(adaptive(mark, adaptivePx), new URL('ic_launcher_foreground.png', dir));
  await render(adaptive(monochromeMark, adaptivePx), new URL('ic_launcher_monochrome.png', dir));
  console.log(`mipmap-${name}: ${legacyPx}px legacy, ${adaptivePx}px adaptive`);
}

await copyFile(sourceFile, new URL('public/favicon.svg', root));
