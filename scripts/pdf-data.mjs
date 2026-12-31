// pdf-data.mjs
// Packs the character maps, fonts, and decoders pdf.js needs for some documents into one file, so the plugin serves one and not two hundred.

import { readFile, readdir, writeFile } from 'node:fs/promises';
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';

const FROM = new URL('../node_modules/pdfjs-dist/', import.meta.url);
const [, , to] = process.argv;
// The scripts in a PDF never run, so their engine stays out.
const wanted = name => !name.startsWith('quickjs') && !name.startsWith('LICENSE_QUICKJS') && !name.startsWith('LICENSE_PDFJS_QUICKJS');
// Every build writes the same bytes from the same files.
const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, level: 9, lastModDate: new Date(Date.UTC(2000, 0, 1)), extendedTimestamp: false });
for (const folder of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) {
    for (const name of (await readdir(new URL(folder, FROM))).filter(wanted).sort()) {
        await writer.add(folder + '/' + name, new Uint8ArrayReader(new Uint8Array(await readFile(new URL(folder + '/' + name, FROM)))));
    }
}
await writeFile(to, await writer.close());
