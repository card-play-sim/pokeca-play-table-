// Node-only adapter for the real module-worker code; Chromium separately
// verifies genuine browser Worker/IndexedDB. Only fixture app bytes are read.
import {parentPort} from 'node:worker_threads';
import fs from 'node:fs';
globalThis.self={postMessage:x=>parentPort.postMessage(x)};
globalThis.fetch=async url=>{
 if(!String(url).includes('/ui/engine.bundle.js?build='))throw Error('unexpected fixture request');
 return new Response(fs.readFileSync('ui/engine.bundle.js'),{status:200});
};
await import('../ui/tactical-review-worker.mjs');
parentPort.on('message',data=>self.onmessage({data}));
