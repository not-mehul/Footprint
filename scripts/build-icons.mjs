// Renders the Android launcher icons from assets/icon-source.svg.
// Run with `npm run icons` after editing the SVG, then rebuild the app.
//
//   mipmap-*/ic_launcher_foreground.png adaptive foreground: #mark alone, also the
//                                       splash screen's icon
//   mipmap-*/ic_launcher_monochrome.png themed icon: #mark in white (Android 13+)
//
// Footprint needs Android 10 or later, so every launcher takes the adaptive icon
// (mipmap-anydpi/ic_launcher.xml) and no whole-tile PNG is needed. Its
// background is drawable/ic_launcher_background.xml, the same gradient as
// #backdrop. public/favicon.svg is a copy of the source, for the README.

import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = new URL('../', import.meta.url);
const res = new URL('android/app/src/main/res/', root);
const sourceFile = new URL('assets/icon-source.svg', root);
const source = await readFile(sourceFile, 'utf8');

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
// The source is drawn on the 108-unit adaptive-icon grid. Launchers mask the
// foreground to its central 72dp, and only a 66dp circle is sure to show; the
// loop reaches 26 units from the centre, so at this scale it stays well inside.
const GRID = 108;
const ADAPTIVE_SCALE = 0.86;

const mark = source.match(/<g id="mark">[\s\S]*?<\/g>/)?.[0];
if (!mark) throw new Error('assets/icon-source.svg must contain a <g id="mark"> group');

// Themed icons are one colour, drawn from alpha: the way still to go goes faint
// and the gold dot, which would merge into the walked line, is left out.
const monochromeMark = mark
  .replace(/<circle[^>]*data-dot[^>]*\/>/, '')
  .replace(/<path[^>]*data-track[^>]*\/>/, (track) => track.replace('/>', ' stroke-opacity="0.35"/>'))
  .replace(/(fill|stroke)="#[0-9a-fA-F]{3,8}"/g, '$1="#ffffff"');

const adaptive = (body, px) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${GRID} ${GRID}">` +
  `<g transform="translate(54 54) scale(${ADAPTIVE_SCALE}) translate(-54 -55)">${body}</g></svg>`;

const render = (svg, file) => sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(fileURLToPath(file));

for (const [name, density] of Object.entries(DENSITIES)) {
  const dir = new URL(`mipmap-${name}/`, res);
  await mkdir(dir, { recursive: true });
  const px = Math.round(GRID * density);
  await render(adaptive(mark, px), new URL('ic_launcher_foreground.png', dir));
  await render(adaptive(monochromeMark, px), new URL('ic_launcher_monochrome.png', dir));
  console.log(`mipmap-${name}: ${px}px`);
}

await copyFile(sourceFile, new URL('public/favicon.svg', root));
