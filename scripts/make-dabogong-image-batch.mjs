import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const limitIndex = args.indexOf("--limit");
const outIndex = args.indexOf("--out");
const limit = limitIndex >= 0 ? Number(args[limitIndex + 1]) : 500;
const output =
  outIndex >= 0 ? args[outIndex + 1] : "tmp/imagegen/dabogong-next-batch.jsonl";
const imageDirectory = "output/imagegen/dabogong-owned";

if (!Number.isInteger(limit) || limit <= 0) {
  throw new Error("--limit must be a positive integer");
}

const plan = JSON.parse(
  fs.readFileSync("tmp/imagegen/dabogong-all-pending.json", "utf8"),
);
const pending = plan.jobs.filter(
  (job) => !fs.existsSync(path.join(imageDirectory, job.out)),
);
const batch = pending.slice(0, limit);

fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(
  output,
  batch.map((job) => JSON.stringify(job)).join("\n") + "\n",
);

console.log(`wrote ${batch.length} pending jobs to ${output}`);
