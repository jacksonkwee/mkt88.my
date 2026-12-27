import { sgBoardHasAnyNumber, sgBoardHasDetailNumbers, sgBoardSanitized, sgHeadlineCard } from "../src/lib/sg-headline.mjs";

const dash = "----";
const partial = sgHeadlineCard({
  date: "28-11-2026 (Sat)",
  first_prize: "1487",
  second_prize: dash,
  third_prize: dash,
  "special-1": dash,
  "special-2": dash,
  "special-6": "0971",
  "special-7": "2810",
  "consolation-1": "0795",
});

if (!partial) throw new Error("Singapore headline card was not created");
if (partial.date !== "28-11-2026 (Sat)" || partial.first_prize !== "1487") {
  throw new Error("Singapore headline date or 1st prize was lost");
}
if (partial.second_prize !== dash || partial.third_prize !== dash) {
  throw new Error("Singapore headline feed took ownership of 2nd or 3rd prize");
}
for (let i = 1; i <= 15; i++) {
  if (partial["special-" + i] !== dash) throw new Error("Singapore headline feed leaked starter-" + i);
}
for (let i = 1; i <= 10; i++) {
  if (partial["consolation-" + i] !== dash) throw new Error("Singapore headline feed leaked consolation-" + i);
}

const noFirst = sgHeadlineCard({
  date: "29-11-2026 (Sun)",
  first_prize: dash,
  second_prize: "8519",
  "special-1": "0971",
});
if (noFirst !== null) {
  throw new Error("Singapore headline emitted a blank date-only card");
}

if (sgHeadlineCard(null) !== null) throw new Error("Empty Singapore headline should stay empty");

if (!sgBoardHasAnyNumber({ date: "29-11-2026 (Sun)", "consolation-1": "1078" })) {
  throw new Error("Singapore consolation-only live board was rejected");
}
if (sgBoardHasAnyNumber({ date: "29-11-2026 (Sun)" })) {
  throw new Error("Singapore date without numbers was accepted as live");
}

const unfinished = { date: "20-12-2026 (Sun)", first_prize: dash, second_prize: dash, third_prize: dash };
["2446", "1648", "9632", "9725", "8660", "4752", "9725", "9632", "1648", "2446"]
  .forEach((value, i) => { unfinished["special-" + (i + 1)] = value; });
["4587", "6912", "6823", "4428", "4259", "8904", "5105", "6285", "1068", "4335"]
  .forEach((value, i) => { unfinished["consolation-" + (i + 1)] = value; });
const cleaned = sgBoardSanitized(unfinished);
for (let i = 1; i <= 15; i++) {
  if (cleaned["special-" + i] !== dash) throw new Error("Duplicate Singapore starters were not cleared");
}
if (cleaned["consolation-1"] !== "4587" || cleaned["consolation-10"] !== "4335") {
  throw new Error("Singapore sanitizer removed the valid consolation grid");
}

const complete = { ...unfinished, first_prize: "0707", second_prize: "9914", third_prize: "1013" };
["2446", "1648", "9632", "9725", "4752", "8660", "6248", "2711", "7504", "5418"]
  .forEach((value, i) => { complete["special-" + (i + 1)] = value; });
for (let i = 11; i <= 15; i++) complete["special-" + i] = dash;
if (JSON.stringify(sgBoardSanitized(complete)) !== JSON.stringify(complete)) {
  throw new Error("Singapore sanitizer changed a valid complete board");
}
if (!sgBoardHasDetailNumbers(complete)) throw new Error("Singapore live detail board was not recognised");
if (sgBoardHasDetailNumbers({ date: complete.date, first_prize: "0707" })) {
  throw new Error("Singapore headline-only board was treated as a detail board");
}
console.log("Singapore headline contract OK");
