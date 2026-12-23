// Collects the licence text of everything that ships inside LABVERSE into public/licenses.txt.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const PK = ['three', 'react', 'react-dom', 'scheduler', 'zustand', 'idb', 'pdfjs-dist', '@capacitor/core', '@capacitor/app', '@capacitor/filesystem', '@capacitor/share', '@capacitor/android', '@capacitor/synapse', '@fontsource/prompt', '@fontsource/ibm-plex-mono', '@fontsource/ibm-plex-sans-thai'];
const line = '='.repeat(78), out = [`LABVERSE uses the free software listed here. Each part keeps its own licence.

ngspice 47 with XSPICE runs in WebAssembly as the circuit solver. LABVERSE changes a few of its source files; every
change is listed in native/ngspice/build.mjs together with the script that rebuilds the module from the original
source. The XSPICE "table" models (GPL) and the "tlines" library are not included. The parameter parser "numparam"
is covered by the LGPL 2 or later; the build script lets you replace it and link the module again.

No software, firmware, screen graphics or fonts of MCP, Hantek or any other instrument maker are included. Product
names are used only to say which instrument is modelled.`];
const cp = ['.toolchain/ngspice/vendor/ngspice/COPYING', 'docs/ngspice-COPYING.txt'].find(existsSync), ng = readFileSync(cp, 'utf8'); writeFileSync('docs/ngspice-COPYING.txt', ng);
out.push(`${line}\nngspice 47\nModified BSD and compatible licences\n${line}\n\n${ng.trim()}`);
for (const p of PK) { const d = `node_modules/${p}`, j = JSON.parse(readFileSync(`${d}/package.json`, 'utf8')), f = readdirSync(d).find((x) => /^licen[cs]e/i.test(x)); out.push(`${line}\n${p} ${j.version}\n${j.license}\n${line}\n\n${readFileSync(`${d}/${f}`, 'utf8').trim()}`); }
writeFileSync('public/licenses.txt', out.join('\n\n\n') + '\n'); console.log(`public/licenses.txt: ${PK.length + 1} parts`);
