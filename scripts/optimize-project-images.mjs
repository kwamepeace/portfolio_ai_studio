import { mkdir } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const projectsDirectory = path.join(process.cwd(), "public", "projects");
const outputDirectory = path.join(projectsDirectory, "optimized");
const sourceFiles = [
  "dermapharm-live.jpg",
  "nafex-live.avif",
  "nafex-admin-live.png",
  "pharmacare-pwa-live.png",
  "pharmacare-portal-live.png",
];
const widths = [640, 1200];

const optimize = async (sourceFile, width, format) => {
  const baseName = path.parse(sourceFile).name;
  const outputFile = path.join(outputDirectory, `${baseName}-${width}.${format}`);
  const image = sharp(path.join(projectsDirectory, sourceFile))
    .rotate()
    .resize({ width, withoutEnlargement: true });

  if (format === "avif") {
    await image.avif({ quality: 55, effort: 4 }).toFile(outputFile);
  } else {
    await image.webp({ quality: 78, effort: 4 }).toFile(outputFile);
  }

  console.log(`Created ${path.relative(process.cwd(), outputFile)}`);
};

await mkdir(outputDirectory, { recursive: true });
await Promise.all(
  sourceFiles.flatMap((sourceFile) =>
    widths.flatMap((width) => [
      optimize(sourceFile, width, "avif"),
      optimize(sourceFile, width, "webp"),
    ])
  )
);
