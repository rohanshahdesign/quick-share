// Renders the app icon SVG to PNGs with the preinstalled Playwright Chromium.
// Usage: node scripts/make-icons.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright"); // preinstalled globally or via devDependency
import { writeFileSync } from "node:fs";

// Two phones touching; the contact point in the signal colour.
const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#0a0a0a"/>
  <g transform="translate(256 256) scale(${1 - pad}) translate(-256 -256)">
    <rect x="118" y="132" width="134" height="248" rx="30" fill="#f1f0ec" transform="rotate(-8 252 256)"/>
    <rect x="260" y="132" width="134" height="248" rx="30" fill="none" stroke="#f1f0ec" stroke-width="16" transform="rotate(8 260 256)"/>
    <circle cx="256" cy="256" r="22" fill="#ff5a1f"/>
  </g></svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
const out = [
  ["icon-192.png", 192, 0],
  ["icon-512.png", 512, 0],
  ["maskable-512.png", 512, 0.22],
  ["apple-touch-icon.png", 180, 0.08],
];
for (const [name, size, pad] of out) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0}</style><img src="data:image/svg+xml;base64,${Buffer.from(svg(pad)).toString("base64")}" width="${size}" height="${size}">`);
  writeFileSync(`public/icons/${name}`, await page.screenshot({ omitBackground: false }));
}
writeFileSync("public/icon.svg", svg(0));
await browser.close();
console.log("icons written");
