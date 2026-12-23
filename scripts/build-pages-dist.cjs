#!/usr/bin/env node
/**
 * Assemble the Cloudflare Pages delivery directory (dist/).
 *
 * The file set is exactly the Workers delivery set: this script first runs
 * scripts/build-workers-dist.cjs (assemble + PWA release-manifest hash
 * verification + size/file-count limits), then copies worker/gate.js to
 * dist/_worker.js so the Pages project runs the same password gate in
 * "advanced mode" in front of the static assets.
 *
 * Cloudflare Pages project settings (dashboard):
 *   Build command:     node scripts/build-pages-dist.cjs
 *   Build output dir:  dist
 *   Environment variable GATE_PASSWORD (Production and Preview, encrypted)
 *   must be set, or the gate stays open — see
 *   docs/cloudflare-workers-migration.md.
 *
 * Usage: node scripts/build-pages-dist.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-workers-dist.cjs')], {
  stdio: 'inherit',
});

const gateSource = path.join(ROOT, 'worker', 'gate.js');
const workerOut = path.join(DIST, '_worker.js');
fs.copyFileSync(gateSource, workerOut);

if (!fs.existsSync(workerOut) || fs.readFileSync(workerOut, 'utf8') !== fs.readFileSync(gateSource, 'utf8')) {
  console.error('Pages dist verification FAILED: dist/_worker.js does not match worker/gate.js');
  process.exit(1);
}
console.log('Pages dist OK: dist/_worker.js installed from worker/gate.js');
