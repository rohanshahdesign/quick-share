// Renders the app icon SVG to PNGs with the preinstalled Playwright Chromium.
// Usage: node scripts/make-icons.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright"); // preinstalled globally or via devDependency
import { writeFileSync } from "node:fs";

const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>
  <rect width="512" height="512" fill="#07070b"/>
  <g transform="translate(256 256) scale(${1 - pad}) translate(-256 -256)">
    <circle cx="256" cy="256" r="150" fill="url(#g)"/>
    <circle cx="256" cy="256" r="200" fill="none" stroke="#8b5cf6" stroke-opacity=".45" stroke-width="10"/>
    <g fill="none" stroke="#fff" stroke-width="16" stroke-linejoin="round">
      <rect x="166" y="196" width="76" height="132" rx="18"/>
      <rect x="270" y="168" width="76" height="132" rx="18"/>
    </g>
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
