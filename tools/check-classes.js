#!/usr/bin/env node
/**
 * Checks that every CSS class app.js can emit actually exists in styles.css.
 *
 * styles.css holds a static subset of Tailwind rather than the whole framework,
 * because the app has no build step. The consequence is a silent failure mode:
 * a class that is not in the file does nothing, with no error anywhere — a
 * gradient simply ends in transparent, a bar chart has no height. That is how
 * `to-pink-400` went missing from the time-up screen unnoticed.
 *
 * Usage:  node tools/check-classes.js
 * Exits non-zero if anything is missing, so it works as a pre-commit check.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

/**
 * Class names only ever reach the DOM through a string literal in app.js, so
 * every literal is a candidate. This over-collects (prose comes along too) and
 * the known-prefix filter below discards the noise; the direction of the error
 * matters — over-collecting produces a false alarm you can see, while
 * under-collecting silently misses a real bug.
 */
const STRING_LITERAL = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g;

// Tailwind families the app draws on. A token must start with one of these, or
// be one of the standalone utilities, to be treated as a class.
const PREFIXES = [
  'bg-', 'text-', 'border-', 'rounded', 'p-', 'px-', 'py-', 'pt-', 'pb-', 'pl-', 'pr-',
  'm-', 'mx-', 'my-', 'mt-', 'mb-', 'ml-', 'mr-', 'w-', 'h-', 'min-h-', 'min-w-',
  'max-w-', 'max-h-', 'flex-', 'grid-', 'col-', 'gap-', 'items-', 'justify-', 'self-',
  'space-', 'font-', 'leading-', 'tracking-', 'shadow', 'opacity-', 'z-', 'inset-',
  'top-', 'left-', 'right-', 'bottom-', 'from-', 'via-', 'to-', 'transition', 'duration-',
  'transform', 'scale-', 'cursor-', 'overflow-', 'object-', 'aspect-', 'list-',
  'whitespace-', 'drop-shadow', 'brightness-', 'hover:', 'focus:', 'active:', 'disabled:',
  'md:', 'sm:', 'lg:'
];

const STANDALONE = new Set([
  'flex', 'grid', 'block', 'inline', 'hidden', 'relative', 'absolute', 'fixed', 'static',
  'italic', 'underline', 'uppercase', 'lowercase', 'capitalize', 'truncate', 'grayscale',
  'invisible', 'container', 'sr-only'
]);

function isClassToken(token) {
  if (!/^[a-z0-9]/.test(token)) return false;
  if (!/^[a-zA-Z0-9:_\-[\]./%]+$/.test(token)) return false;
  if (STANDALONE.has(token)) return true;
  return PREFIXES.some((prefix) => token.startsWith(prefix));
}

const tokens = new Set();
for (const literal of app.match(STRING_LITERAL) || []) {
  const parts = literal.slice(1, -1).trim().split(/\s+/);
  if (parts.length === 0 || parts[0] === '') continue;

  // Every token has to look like a class, or this is prose that happens to
  // contain one — "Water rises as invisible vapour" would otherwise report
  // `invisible` as a missing utility.
  if (!parts.every(isClassToken)) continue;

  for (const token of parts) {
    // A lone bare word ('hidden' as a style value, 'flex' in a comment) is not
    // distinguishable from a class by its text alone, so it is left out. Real
    // single-class strings in this app all carry a dash or a variant colon.
    if (parts.length === 1 && !/[-:]/.test(token)) continue;
    tokens.add(token);
  }
}

/** Tailwind escapes : . [ ] / and % with a backslash in the selector it emits. */
function selectorPattern(name) {
  const escaped = name.replace(/[.:[\]/%]/g, (ch) => '\\\\\\' + ch).replace(/[+*?^$(){}|]/g, '\\$&');
  return new RegExp('\\.' + escaped + '(?![a-zA-Z0-9_-])');
}

const missing = [...tokens].sort().filter((token) => !selectorPattern(token).test(css));

console.log(`Checked ${tokens.size} class names used in app.js against styles.css.`);

if (missing.length === 0) {
  console.log('All present.');
  process.exit(0);
}

console.error(`\n${missing.length} class(es) used but NOT defined in styles.css:`);
missing.forEach((name) => console.error('  ' + name));
console.error('\nAdd them to the custom utilities block at the end of styles.css.');
process.exit(1);
