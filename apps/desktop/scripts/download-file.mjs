import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const [url, out] = process.argv.slice(2);
if (!url || !out) {
  console.error('usage: node download-file.mjs <url> <output>');
  process.exit(1);
}
console.log('downloading', url);
const res = await fetch(url, { redirect: 'follow' });
if (!res.ok || !res.body) {
  console.error('HTTP error', res.status);
  process.exit(1);
}
await pipeline(Readable.fromWeb(res.body), createWriteStream(out));
console.log('saved to', out);
