#!/usr/bin/env node
// An app never defines a class the design package defines (style.md §18):
// no rule in Footprint's own styles may start with one of dusk-dawn's
// classes. Layout around a shared control goes in an app class of its own
// ("the summary's .stack"), never on the control's class.
//
// Checks src/styles/*.css and every <style> block in src/**/*.svelte.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const pkg = readFileSync(new URL('../node_modules/dusk-dawn/css/components.css', import.meta.url), 'utf8');
const owned = new Set([...pkg.matchAll(/\.([a-z][a-z0-9-]*)/g)].map((m) => m[1]));
// State classes the package also uses as modifiers; an app may set its own `is-*` flags.
for (const c of [...owned]) if (/^is-/.test(c)) owned.delete(c);

function files(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(css|svelte)$/.test(name)) out.push(p);
  }
  return out;
}

/** Selectors of every rule, outside @keyframes, from CSS text. */
function selectors(css) {
  const out = [];
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const re = /([^{};]+)\{/g;
  let depthKeyframes = false;
  for (const m of clean.matchAll(re)) {
    const head = m[1].trim();
    if (head.startsWith('@')) {
      depthKeyframes = /^@keyframes/.test(head);
      continue;
    }
    if (depthKeyframes && /^(from|to|\d+%)/.test(head)) continue;
    depthKeyframes = false;
    for (const sel of head.split(',')) out.push(sel.trim());
  }
  return out;
}

const problems = [];
for (const file of files('src')) {
  let css = readFileSync(file, 'utf8');
  if (file.endsWith('.svelte')) css = [...css.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
  for (const sel of selectors(css)) {
    // The first compound selector, with :global( ) unwrapped.
    const first = sel.replace(/:global\(([^)]*)\)/g, '$1').trim().split(/[\s>+~]+/)[0] ?? '';
    const cls = first.match(/^\.([a-z][a-z0-9-]*)/);
    if (cls && owned.has(cls[1])) problems.push(`${file}: "${sel}" starts with dusk-dawn's .${cls[1]}`);
  }
}

if (problems.length) {
  console.error(`Class check failed: ${problems.length} rules restyle dusk-dawn's classes.\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log('Class check passed: no app rule starts with a dusk-dawn class.');
