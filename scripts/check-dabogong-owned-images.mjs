import fs from "node:fs";
import path from "node:path";

const manifest = JSON.parse(
  fs.readFileSync("src/components/dabogong-images.json", "utf8"),
);
const sourceFiles = [
  "src/components/DaBoGongApp.tsx",
  "src/app/api/dabogong/route.ts",
  "src/app/api/dabogong/img/route.ts",
];

for (const file of sourceFiles) {
  const source = fs.readFileSync(file, "utf8");
  if (/4dmanager|repo2\.4dmanager/i.test(source)) {
    throw new Error(`${file} references a third-party Dabogong image host`);
  }
}

for (const imagePath of new Set(Object.values(manifest.images))) {
  if (!imagePath.startsWith("/sites/mkt88/app/dabogong-owned/")) {
    throw new Error(`Unexpected owned image path: ${imagePath}`);
  }
  const localPath = path.join("public", imagePath);
  if (!fs.existsSync(localPath)) {
    throw new Error(`Manifest image is missing: ${localPath}`);
  }
}

console.log(
  `Owned Dabogong images OK: ${Object.keys(manifest.images).length} numbers, ` +
    `${new Set(Object.values(manifest.images)).size} files`,
);
