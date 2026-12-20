// Builds every Life OS icon from one vector source: the Radiant Morning Star.
//
// A four-point star that is also a cross (the long lower arm), with short rays
// of light going out in every direction, gold on deep indigo: guidance,
// faith, and light that reaches outward. Outputs:
//   public/lifeos/*  (Life OS PWA, tab icon; the portfolio keeps favicon_io/)
//   native/app/src/main/res/mipmap-*/ic_launcher_{foreground,background}.png
//     + adaptive XML, at full 108dp per density, for the Android app
//
// Usage: node scripts/build-icons.mjs

import sharp from "sharp";
import { writeFileSync, mkdirSync } from "node:fs";

const INDIGO = "#1C1757";
const INDIGO_DEEP = "#120E3D";
const GOLD = "#E8BD5A";
const GOLD_LIGHT = "#F6D98E";

// The star and its rays in a 108-unit box (Android's adaptive-icon grid).
// `scale` shrinks it about the centre so the rays stay inside the visible
// 72-unit area once a launcher masks the icon.
const star = (scale = 1) => {
  const t = `translate(54 54) scale(${scale}) translate(-54 -54)`;
  const rays = [
    "M54 10 V20", "M54 88 V98", "M10 54 H20", "M88 54 H98",
    "M23 23 L30 30", "M85 23 L78 30", "M23 85 L30 78", "M85 85 L78 78",
  ];
  return `
  <defs>
    <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${GOLD_LIGHT}"/>
      <stop offset="1" stop-color="${GOLD}"/>
    </linearGradient>
  </defs>
  <g transform="${t}">
    <g stroke="${GOLD}" stroke-width="2.4" stroke-linecap="round" opacity="0.6">
      ${rays.map((d) => `<path d="${d}"/>`).join("")}
    </g>
    <path d="M54 24 C56.4 44 59.6 50.6 74 54 C59.6 57.4 56.4 64 54 86 C51.6 64 48.4 57.4 34 54 C48.4 50.6 51.6 44 54 24Z" fill="url(#gold)"/>
  </g>`;
};

const background = `
  <defs>
    <radialGradient id="bg" cx="50%" cy="45%" r="75%">
      <stop offset="0" stop-color="#2E2580"/>
      <stop offset="0.55" stop-color="${INDIGO}"/>
      <stop offset="1" stop-color="${INDIGO_DEEP}"/>
    </radialGradient>
  </defs>
  <rect width="108" height="108" fill="url(#bg)"/>`;

const svg = (body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="1024" height="1024">${body}</svg>`);
const png = (body, size, file) => sharp(svg(body)).resize(size, size).png().toFile(file);

mkdirSync("public/lifeos", { recursive: true });

// PWA / browser icons. "any" icons are rounded tiles; maskable is full-bleed.
const rounded = `<clipPath id="r"><rect width="108" height="108" rx="24"/></clipPath><g clip-path="url(#r)">${background}${star(0.92)}</g>`;
await png(rounded, 192, "public/lifeos/icon-192.png");
await png(rounded, 512, "public/lifeos/icon-512.png");
await png(background + star(0.78), 512, "public/lifeos/maskable-512.png");
await png(background + star(0.92), 180, "public/lifeos/apple-touch-icon.png");
await png(rounded, 32, "public/lifeos/favicon-32.png");
await png(rounded, 16, "public/lifeos/favicon-16.png");
writeFileSync("public/lifeos/icon.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">${rounded}</svg>`);

// Adaptive launcher layers, 108dp at each density.
const RES = "native/app/src/main/res";
const DENSITIES = { ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, k] of Object.entries(DENSITIES)) {
  const px = Math.round(108 * k);
  mkdirSync(`${RES}/mipmap-${d}`, { recursive: true });
  await png(star(0.78), px, `${RES}/mipmap-${d}/ic_launcher_foreground.png`);
  await png(background, px, `${RES}/mipmap-${d}/ic_launcher_background.png`);
}
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
writeFileSync(`${RES}/mipmap-anydpi-v26/ic_launcher.xml`, adaptive);
writeFileSync(`${RES}/mipmap-anydpi-v26/ic_launcher_round.xml`, adaptive);

console.log("Morning Star icons written to public/lifeos/ and the Android app");
