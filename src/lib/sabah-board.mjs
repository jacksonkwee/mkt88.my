const DASH = "----";
const fourDigits = (value) => /^\d{4}$/.test(String(value ?? "").trim()) ? String(value).trim() : DASH;

/**
 * Apply Sabah 88's official board, including its deliberate blank holes.
 *
 * The operator draws 1st/2nd/3rd out of the thirteen special boxes and leaves
 * those three boxes blank. The generic same-draw cache merge treats blanks as
 * "no news", so it can put old numbers back into the holes and repeat other
 * specials. This helper reapplies the official board and both cell id schemes.
 */
export function applySabahOfficial(base, official) {
  const out = { ...(base || {}), ...(official || {}) };
  for (let i = 1; i <= 15; i++) {
    const value = i <= 13 ? fourDigits(official?.["special-" + i]) : DASH;
    out["special-" + i] = value;
    out["special_number_" + i] = value;
  }
  for (let i = 1; i <= 10; i++) {
    const value = fourDigits(official?.["consolation-" + i]);
    out["consolation-" + i] = value;
    out["consolation_number_" + i] = value;
  }
  return out;
}
