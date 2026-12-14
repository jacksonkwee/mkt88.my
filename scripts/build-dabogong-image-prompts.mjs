import fs from "node:fs";

const dictionary = JSON.parse(
  fs.readFileSync("src/components/dabogong-dict.json", "utf8"),
).e;
const manifest = JSON.parse(
  fs.readFileSync("src/components/dabogong-images.json", "utf8"),
);

const generatedKeywords = new Set();
for (const number of Object.keys(manifest.images)) {
  const entry = dictionary[number];
  if (entry) generatedKeywords.add(entry[0]);
}

const canonicalByKeyword = new Map();
for (const [number, entry] of Object.entries(dictionary)) {
  if (!canonicalByKeyword.has(entry[0])) {
    canonicalByKeyword.set(entry[0], { number, keyword: entry[0], meaning: entry[1] || entry[0] });
  }
}

const pending = [...canonicalByKeyword.values()].filter(
  (entry) => !generatedKeywords.has(entry.keyword),
);

const jobs = pending.map((entry) => ({
  prompt:
    `an original, friendly hand-drawn cartoon illustration depicting "${entry.meaning}" ` +
    `(Chinese keyword: ${entry.keyword}); make the intended subject, object, or setting immediately recognizable and keep the scene simple; ` +
    "use a tasteful symbolic representation and avoid graphic details",
  use_case: "stylized-concept",
  out: `${entry.number}.png`,
  size: "1024x1024",
  quality: "medium",
  style:
    "clean hand-drawn cartoon illustration with bold consistent ink outlines, simple flat shapes, restrained shading and a polished commercial illustration finish",
  composition:
    "square composition, one clear centered focal subject, full subject visible, generous margins and minimal background",
  color_palette:
    "warm cream background, MKT88 red, soft gold and dark ink, with only the colors needed to keep the subject recognizable",
  constraints:
    "original artwork only; no text, Chinese characters, letters, numbers, captions, logos, trademarks, signatures or watermarks; no blood, injury, realistic weapons, nudity or explicit sexual content; do not copy any existing lottery-chart composition",
}));

fs.mkdirSync("tmp/imagegen", { recursive: true });
fs.writeFileSync(
  "tmp/imagegen/dabogong-all-pending.jsonl",
  jobs.map((job) => JSON.stringify(job)).join("\n") + "\n",
);
fs.writeFileSync(
  "tmp/imagegen/dabogong-all-pending.json",
  JSON.stringify({ total: jobs.length, jobs }, null, 2) + "\n",
);

console.log(
  `prepared ${jobs.length} pending keyword images (${generatedKeywords.size} keywords already generated)`,
);
