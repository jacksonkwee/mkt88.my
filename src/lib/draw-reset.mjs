const clean = (value) => String(value ?? "").trim();
const dash = (value) => !clean(value) || /^----+$/.test(clean(value));

function dayOf(value) {
  const label = clean(value);
  const dmy = /(\d{2})-(\d{2})-(\d{4})/.exec(label);
  if (dmy) return Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(label);
  return iso ? Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])) : 0;
}

function drawNoOf(value) {
  const text = clean(value);
  return dash(text) ? "" : text;
}

/** A newer date or a different published draw number starts a new draw. */
export function drawHasMoved(before, after) {
  if (!before || !after) return false;
  const beforeDay = dayOf(before.date);
  const afterDay = dayOf(after.date);
  if (beforeDay && afterDay && afterDay > beforeDay) return true;
  const beforeNo = drawNoOf(before.draw_no ?? before.drawNo);
  const afterNo = drawNoOf(after.draw_no ?? after.drawNo);
  return !!beforeNo && !!afterNo && beforeNo !== afterNo;
}

/**
 * Remove values inherited from the previous draw.
 *
 * A changed value belongs to the new draw and is kept. A value that was not
 * published in the new payload, or is exactly the previous draw's value, is
 * cleared until the operator publishes the new one.
 */
export function resetInheritedDrawFields(before, after) {
  if (!before || !after || !drawHasMoved(before, after)) return { ...after };
  const out = { ...after };
  for (const key of Object.keys(before)) {
    if (key === "date" || key === "draw_no") continue;
    const oldValue = clean(before[key]);
    if (!oldValue || dash(oldValue)) continue;
    const newValue = clean(after[key]);
    if (!newValue || dash(newValue) || newValue === oldValue) {
      out[key] = key === "zodiac" ? "" : "----";
    }
  }
  const beforeDay = dayOf(before.date);
  const afterDay = dayOf(after.date);
  const beforeNo = drawNoOf(before.draw_no ?? before.drawNo);
  const afterNo = drawNoOf(after.draw_no ?? after.drawNo);
  if (beforeDay && afterDay && afterDay > beforeDay && beforeNo && beforeNo === afterNo) {
    out.draw_no = "----";
  }
  return out;
}
