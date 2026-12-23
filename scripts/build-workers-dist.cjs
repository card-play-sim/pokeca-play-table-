#!/usr/bin/env node
/**
 * Assemble the Cloudflare Workers static-assets directory (dist/).
 *
 * The set of files mirrors the GitHub Pages / Cloudflare Pages delivery set:
 * the app shell at the repository root, ui/, engine/, and the runtime data
 * files the app actually reads. Repository-only material (reports/, tests/,
 * docs/, research/, tools/, scripts/, .github/) is never shipped.
 *
 * After copying, every entry of the PWA release manifest embedded in sw.js
 * is verified against dist/ (presence + SHA-256), so a delivery set that
 * would fail the in-app update check cannot be deployed. Workers static
 * assets limits (20,000 files, 25 MiB per file) are enforced as well.
 *
 * Usage: node scripts/build-workers-dist.cjs [--verify-only]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const MAX_FILES = 20000; // Cloudflare Workers static assets limit
const MAX_FILE_BYTES = 25 * 1024 * 1024; // Cloudflare Workers static assets limit

const ROOT_EXTENSIONS = new Set(['.html', '.webmanifest', '.png', '.svg', '.js']);
const COPY_DIRS = ['ui', 'engine', path.join('data', 'reference-effects')];
const DATA_TOP_EXTENSIONS = new Set(['.json', '.svg']);
const COPY_FILES = [
  path.join('data', 'deck-building', 'catalog.json'),
  path.join('data', 'deck-building', 'm7-official-image-extension.json'),
  path.join('data', 'deck-building', 'official-import-verified-extension.json'),
  path.join('data', 'effect-extensions', 'compiled.json'),
];

function copyFileRel(rel) {
  const src = path.join(ROOT, rel);
  const dst = path.join(DIST, rel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function copyDirRel(rel) {
  const srcDir = path.join(ROOT, rel);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const childRel = path.join(rel, entry.name);
    if (entry.isDirectory()) copyDirRel(childRel);
    else if (entry.isFile()) copyFileRel(childRel);
  }
}

function assemble() {
  fs.rmSync(DIST, { recursive: true, force: true });
  fs.mkdirSync(DIST, { recursive: true });

  // App shell at the repository root (same glob set as the Pages build).
  for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (entry.isFile() && ROOT_EXTENSIONS.has(path.extname(entry.name))) {
      copyFileRel(entry.name);
    }
  }

  for (const dir of COPY_DIRS) copyDirRel(dir);

  // Top-level data files only; data/ subdirectories are evidence/intake
  // material except for the explicit runtime files below.
  const dataDir = path.join(ROOT, 'data');
  for (const entry of fs.readdirSync(dataDir, { withFileTypes: true })) {
    if (entry.isFile() && DATA_TOP_EXTENSIONS.has(path.extname(entry.name))) {
      copyFileRel(path.join('data', entry.name));
    }
  }

  for (const rel of COPY_FILES) copyFileRel(rel);
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function listFiles(dir, base, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFiles(full, base, out);
    else if (entry.isFile()) out.push(path.relative(base, full));
  }
  return out;
}

function verify() {
  const swSource = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
  const match = swSource.match(/const FILES=(\{[\s\S]*?\});/);
  if (!match) throw new Error('sw.js: PWA release manifest (FILES) not found');
  const manifest = JSON.parse(match[1]);
  const entries = Object.entries(manifest);
  const problems = [];
  for (const [url, expected] of entries) {
    const rel = url.split('?')[0].replace(/^\.\//, '');
    const target = rel === '' ? path.join(DIST, 'index.html') : path.join(DIST, rel);
    if (!fs.existsSync(target)) {
      problems.push(`missing: ${url}`);
    } else if (sha256(target) !== expected) {
      problems.push(`hash mismatch: ${url}`);
    }
  }

  const files = listFiles(DIST, DIST, []);
  let maxBytes = 0;
  let totalBytes = 0;
  for (const rel of files) {
    const size = fs.statSync(path.join(DIST, rel)).size;
    totalBytes += size;
    if (size > maxBytes) maxBytes = size;
    if (size > MAX_FILE_BYTES) problems.push(`over 25 MiB limit: ${rel}`);
  }
  if (files.length > MAX_FILES) {
    problems.push(`too many files: ${files.length} > ${MAX_FILES}`);
  }

  if (problems.length) {
    console.error('Workers dist verification FAILED:');
    for (const p of problems) console.error(' - ' + p);
    process.exit(1);
  }
  console.log(
    `Workers dist OK: ${entries.length} release files verified, ` +
      `${files.length} files total, ${(totalBytes / 1024 / 1024).toFixed(1)} MiB, ` +
      `largest file ${(maxBytes / 1024 / 1024).toFixed(1)} MiB`
  );
}

if (process.argv.includes('--verify-only')) {
  verify();
} else {
  assemble();
  verify();
}
