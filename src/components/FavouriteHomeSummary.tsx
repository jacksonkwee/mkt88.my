"use client";

import { useEffect, useMemo, useState } from "react";
import { FAV_EVENT, loadFavs } from "../lib/favourites";
import { tr, useLang } from "../lib/i18n";
import { useSnap } from "./sites/mkt88/app/use-live-snapshot";
import { navigateInApp } from "../lib/app-navigation";

function todayParts(): { iso: string; card: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value || "";
  const year = get("year");
  const month = get("month");
  const day = get("day");
  return { iso: `${year}-${month}-${day}`, card: `${day}-${month}-${year}` };
}

function isToday(value?: string, today = todayParts()): boolean {
  if (!value) return false;
  return value.includes(today.iso) || value.includes(today.card);
}

/** The primary task in one glance: are any saved numbers in today's board? */
export default function FavouriteHomeSummary() {
  const [lang] = useLang();
  const snap = useSnap();
  const [numbers, setNumbers] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const refresh = () => setNumbers(loadFavs().map((fav) => fav.num));
    refresh();
    window.addEventListener(FAV_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener(FAV_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const hits = useMemo(() => {
    const today = todayParts();
    const found = new Set<string>();
    const wanted = new Set(numbers);
    const collect = (value: unknown) => {
      if (typeof value !== "string") return;
      for (const match of value.matchAll(/\b\d{4}\b/g)) {
        if (wanted.has(match[0])) found.add(match[0]);
      }
    };
    for (const card of Object.values(snap.cards || {})) {
      if (card.date && !isToday(card.date, today)) continue;
      for (const [key, value] of Object.entries(card)) {
        if (key !== "date" && key !== "draw_no" && !/^__/.test(key)) collect(value);
      }
    }
    for (const slot of Object.values(snap.perdana || {})) {
      if (!slot || (slot.date && !isToday(slot.date, today))) continue;
      for (const value of [...slot.prize, ...slot.special, ...slot.cons]) collect(value);
    }
    for (const slot of Object.values(snap.hari || {})) {
      const set = slot?.set;
      if (!set || (set.date && !isToday(set.date, today))) continue;
      for (const value of [...set.prize, ...set.special, ...set.cons]) collect(value);
    }
    return [...found].sort();
  }, [numbers, snap]);

  const search = (event: React.FormEvent) => {
    event.preventDefault();
    const value = query.replace(/\D/g, "").slice(0, 4);
    if (value.length !== 4) return;
    navigateInApp("/number-history?num=" + value);
  };

  return (
    <section style={{ marginBottom: 12, padding: 14, borderRadius: 16, border: "1px solid var(--j-border)", background: "#fff", boxShadow: "0 3px 10px rgba(35,29,23,0.07)" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <strong style={{ color: "#cc0000", fontSize: 16 }}>{tr("favTodayTitle", lang)}</strong>
        <a href="/favourites" style={{ color: "#5b6470", fontSize: 12, fontWeight: 700 }}>{tr("favourite", lang)}</a>
      </div>
      <div style={{ marginTop: 7, fontSize: 14, lineHeight: 1.4 }} aria-live="polite">
        {!numbers.length
          ? tr("favTodayEmpty", lang)
          : hits.length
            ? tr("favTodayHit", lang).replace("{n}", String(hits.length)) + " · " + hits.join("  ")
            : tr("favTodayNone", lang)}
      </div>
      <form onSubmit={search} style={{ display: "flex", gap: 7, marginTop: 11 }}>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value.replace(/\D/g, "").slice(0, 4))}
          inputMode="numeric"
          aria-label={tr("quickSearch", lang)}
          placeholder={tr("quickSearch", lang)}
          style={{ flex: 1, minWidth: 0, minHeight: 42, padding: "0 12px", border: "1px solid var(--j-border)", borderRadius: 12, fontSize: 16, letterSpacing: 3, fontWeight: 700 }}
        />
        <button type="submit" style={{ minHeight: 42, padding: "0 14px", border: 0, borderRadius: 12, background: "#cc0000", color: "#fff", fontWeight: 800 }}>
          {tr("nhSearchBtn", lang)}
        </button>
      </form>
    </section>
  );
}
