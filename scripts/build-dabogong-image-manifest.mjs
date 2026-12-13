import fs from "node:fs";
import path from "node:path";

const dictionary = JSON.parse(
  fs.readFileSync("src/components/dabogong-dict.json", "utf8"),
).e;
const imageDirectory = "public/sites/mkt88/app/dabogong-owned";
const images = new Map();

for (const name of fs.readdirSync(imageDirectory)) {
  if (!name.endsWith(".webp")) continue;
  const number = path.basename(name, ".webp");
  const entry = dictionary[number];
  if (!entry) continue;
  const keyword = entry[0];
  if (!images.has(keyword)) {
    images.set(keyword, `/sites/mkt88/app/dabogong-owned/${name}`);
  }
}

const byNumber = {};
for (const [number, entry] of Object.entries(dictionary)) {
  const image = images.get(entry[0]);
  if (image) byNumber[number] = image;
}

fs.writeFileSync(
  "src/components/dabogong-images.json",
  JSON.stringify(
    {
      generated: new Date().toISOString(),
      total: Object.keys(byNumber).length,
      images: byNumber,
    },
    null,
    2,
  ) + "\n",
);

console.log(
  `mapped ${Object.keys(byNumber).length} numbers to ${images.size} owned keyword images`,
);
