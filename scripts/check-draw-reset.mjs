import { drawHasMoved, resetInheritedDrawFields } from "../src/lib/draw-reset.mjs";

const before = {
  date: "02-12-2026 (Wed)",
  draw_no: "100/26",
  first_prize: "1111",
  second_prize: "2222",
  special_1: "3333",
  six_main: "123456",
  jp7_pool: "USD 1,000.00",
};

if (drawHasMoved(before, { ...before })) {
  throw new Error("Same draw was treated as a draw change");
}

const moved = resetInheritedDrawFields(before, {
  date: "03-12-2026 (Thu)",
  draw_no: "100/26",
  first_prize: "1111",
  second_prize: "4444",
  six_main: "123456",
  jp7_pool: "----",
});
if (moved.first_prize !== "----") {
  throw new Error("An unchanged old first prize survived the draw change");
}
if (moved.second_prize !== "4444") {
  throw new Error("A newly published value was cleared");
}
if (moved.six_main !== "----") {
  throw new Error("The previous 6D value survived the draw change");
}
if (moved.special_1 !== "----" || moved.jp7_pool !== "----") {
  throw new Error("Omitted old result fields were not cleared");
}
if (moved.draw_no !== "----") {
  throw new Error("The old draw number survived a date roll-over");
}

const sameDayNewDraw = resetInheritedDrawFields(before, {
  ...before,
  draw_no: "101/26",
});
if (sameDayNewDraw.first_prize !== "----" || sameDayNewDraw.draw_no !== "101/26") {
  throw new Error("A same-day draw-number change did not clear old results");
}

console.log("Draw roll-over reset OK");
