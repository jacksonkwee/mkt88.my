"use client";

import { useEffect, useRef, useState } from "react";
import LotteryCard, { type LotteryCardData } from "./LotteryCard";
import cardsRaw from "./cards-data.json";
import lottoRaw from "./lotto-data.json";
import { EAST_CARDS } from "./east-cards";
import { SG_CARDS } from "./sg-cards";
import { hariIds, hariNightFirst, perdanaIds, perdanaNightFirst } from "./draw-order";
import { GAME_PAGER_ORDER, gamePagerIndex } from "./game-order";
import { useDrawOrder } from "./use-draw-order";
import { overridesFor, useSnap, type Snap } from "./use-live-snapshot";
import { copyMayWrite, rememberCardDom, restoreLiveStamps } from "./snapshot-values";
import { markSpecialPrizeCells, SPECIAL_PRIZE_MARK_CLASSES } from "./special-prize-ranks";
import { splitSixCard } from "./six-split";
import GamePastFilter from "./GamePastFilter";

const allCards = [
  ...((cardsRaw as unknown as { cards: LotteryCardData[] }).cards || []),
  ...((lottoRaw as unknown as { cards: LotteryCardData[] }).cards || []),
  ...EAST_CARDS,
  ...SG_CARDS,
];
const byId = new Map<string, LotteryCardData>(allCards.map((c) => [c.id, c]));

/** Sortable value for a card date like "28-09-2026 (Mon)". */
function dateScore(label?: string): number {
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(label || "");
  return m ? Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : 0;
}

type PageDef = { title: string; slug?: string; kh?: boolean; ids?: string[] };
const PAGES: PageDef[] = [
  { title: "Magnum 4D", slug: "magnum", ids: ["table-1-2026-09-06", "table-3-2026-09-06", "table-2-2026-09-06"] },
  { title: "Da Ma Cai", slug: "damacai", ids: ["table-4-2026-09-06", "table-5-2026-09-06"] },
  { title: "Sports Toto", slug: "sportstoto", ids: ["table-6-2026-09-06", "table-7-2026-09-06"] },
  // The Toto card has no live feed, so it is a fixed capture the app shows
  // under the 4D draw, exactly as the website does.
  { title: "Singapore 4D", slug: "sg", ids: ["table-11-2026-09-06", "table-12-2026-09-03"] },
  /*
   * Sabah 88 is four boards on one slide: the 4D card, then the three Lotto
   * boards that used to sit inside it. The website page listed them from the
   * start; this pager did not, so on a phone the three Lotto boards disappeared
   * entirely (reported 16 Oct 2026).
   */
  { title: "Sabah 88 沙巴88", slug: "sabah88", ids: [
    "table-10-2026-09-06",
    "table-10-2026-09-06-lotto645",
    "table-10-2026-09-06-lotto5",
    "table-10-2026-09-06-lotto6",
  ] },
  { title: "Cash Sweep 沙捞越", slug: "cashsweep", ids: ["table-9-2026-09-06"] },
  { title: "Sandakan 山打根", slug: "sandakan", ids: ["table-8-2026-09-06"] },
  { title: "Grand Dragon", slug: "grand-dragon", kh: true, ids: ["table-13-2026-09-06", "table-14-2026-09-06-6d"] },
  { title: "Nine Lotto", slug: "nine-lotto", kh: true, ids: ["table-17-2026-09-06", "table-18-2026-09-06-6d"] },
];

/**
 * The Perdana and HariHari slides follow the draw that is actually out: the
 * 3:30 pair sits on top once the 3:30 result is published, and the 7:30 pair
 * moves up when that one is. Each HariHari 6D result stays directly below its
 * own 4D result.
 */
function pagesFor(perdanaNight: boolean, hariNight: boolean): PageDef[] {
  const loss = PAGES.filter((p) => p.title !== "Perdana 4D" && !p.title.startsWith("Lucky HariHari"));
  return [
    ...loss,
    { title: "Perdana 4D", slug: "perdana", kh: true, ids: perdanaIds(perdanaNight) },
    { title: "Lucky HariHari 天天好运", slug: "lucky-harihari", kh: true, ids: hariIds(hariNight) },
  ];
}

function embeddedSixValues(snap: Snap, id: string): Record<string, string> {
  let six: { main: string; subs?: Record<string, string> } | null | undefined;
  if (id.startsWith("table-14")) six = snap.gd6;
  else if (id.startsWith("table-18")) six = snap.nine6;
  else if (id.includes("table-15") && id.endsWith("-6d")) {
    const time = id.includes("-1930") ? "19:30" : id.includes("-1530") ? "15:30" : "";
    six = time && snap.hari ? snap.hari[time]?.six : null;
  }
  if (!six?.main && typeof window !== "undefined") {
    const live = (window as unknown as { __MKT_SNAP__?: Snap }).__MKT_SNAP__;
    if (id.startsWith("table-14")) six = live?.gd6;
    else if (id.startsWith("table-18")) six = live?.nine6;
    else if (id.includes("table-15") && id.endsWith("-6d")) {
      const time = id.includes("-1930") ? "19:30" : id.includes("-1530") ? "15:30" : "";
      six = time && live?.hari ? live.hari[time]?.six : null;
    }
  }
  if (!six?.main) return {};
  return {
    six_main: six.main,
    ...(six.subs || {}),
  };
}

// The order lives in ./game-order so the app's first page can use it
// without pulling this pager (and the card data) into its bundle.
export { GAME_PAGER_ORDER, gamePagerIndex };

/** Put a game's 1st Prize row below the sticky header instead of at page top. */
function scrollToFirstPrize(track: HTMLDivElement, index: number, behavior: ScrollBehavior) {
  const slide = track.children[index] as HTMLElement | undefined;
  if (!slide) return;
  const first = Array.from(slide.querySelectorAll("td.lottery-prize-title"))
    .find((cell) => /^1st(?:\s+Prize)?/i.test((cell.textContent || "").trim()));
  const row = first?.closest("tr");
  if (!row) return;
  const stickyBottom = [
    ...document.querySelectorAll("header.sticky-top, .header-btn-group"),
  ].reduce((bottom, element) => {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return (style.position === "sticky" || style.position === "fixed") && rect.bottom > 0
      ? Math.max(bottom, rect.bottom)
      : bottom;
  }, 0);
  const rowTop = row.getBoundingClientRect().top;
  // The sticky header's height settles after hydration; 34px keeps the first
  // row fully clear even when the game strip expands or a browser bar is shown.
  const target = Math.max(0, window.scrollY + rowTop - stickyBottom - 34);
  if (Math.abs(window.scrollY - target) <= 2) return;
  try {
    window.scrollTo({ top: target, behavior });
  } catch {
    window.scrollTo(0, target);
  }
}

/** A slide's real horizontal start inside the flex track. */
function slideStart(track: HTMLDivElement, index: number): number {
  const first = track.children[0] as HTMLElement | undefined;
  const slide = track.children[index] as HTMLElement | undefined;
  if (!first || !slide) return index * track.clientWidth;
  return slide.offsetLeft - first.offsetLeft;
}

/** Which slide is actually nearest the current scroll position. */
function nearestSlideIndex(track: HTMLDivElement): number {
  let nearest = 0;
  let distance = Infinity;
  for (let i = 0; i < track.children.length; i++) {
    const next = Math.abs(slideStart(track, i) - track.scrollLeft);
    if (next < distance) {
      distance = next;
      nearest = i;
    }
  }
  return nearest;
}

export default function GamePager({ initialIndex = 0, name, snap: serverSnap, showPast, hideLogos }: {
  initialIndex?: number;
  name?: string;
  snap?: unknown;
  showPast?: boolean;
  hideLogos?: boolean;
}) {
  const clockNight = useDrawOrder();
  const ctxSnap = useSnap();
  /*
   * The live copy, not the one the page was rendered with.
   *
   * `serverSnap` never changes after the page loads, so the pager kept the
   * draw order it was opened with: at 3:30pm Perdana and HariHari still showed
   * the 7:30 draw on top while the 3:30 draw was being revealed, even though a
   * fresh page load ordered them correctly (reported 17 Oct 2026). useSnap()
   * follows the boot script's live snapshot, so the order moves with the draw.
   */
  const liveSnap = ctxSnap && ctxSnap.cards && Object.keys(ctxSnap.cards).length ? ctxSnap : null;
  const snap = liveSnap || (serverSnap as ReturnType<typeof useSnap>) || ctxSnap;
  // Each game follows its own published result, not the clock.
  const pages = pagesFor(perdanaNightFirst(snap, clockNight), hariNightFirst(snap, clockNight));
  const idx = name ? gamePagerIndex(name) : initialIndex;

  /*
   * Keep only the active slide and its two neighbours mounted.
   *
   * Mounting all eleven games together put every result card into the Android
   * WebView at once. On slower phones the resulting layout, live-write scans
   * and repaint blocked the main thread, so the next slide looked blank and
   * even the logo could not navigate home. The placeholders keep the scroll
   * geometry, while the next slide is rendered before it can be swiped into.
   */
  const [ready, setReady] = useState(false);
  const [activeIndex, setActiveIndex] = useState(idx);
  const activeIndexRef = useRef(idx);
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setReady(true));
    return () => window.cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    const root = track.current;
    if (!root) return;
    for (const card of Array.from(root.querySelectorAll(".card.outer-box"))) restoreLiveStamps(card);
  }, [activeIndex, ready]);

  // Opening or switching to a game is about its current result. Past results
  // remain below, but the header block no longer pushes 1st Prize off-screen.
  useEffect(() => {
    const root = track.current;
    if (!name || !ready || !root) return;
    let alive = true;
    const timers = [120, 500].map((ms) =>
      window.setTimeout(() => {
        if (alive) scrollToFirstPrize(root, idx, "auto");
      }, ms)
    );
    return () => {
      alive = false;
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [idx, name, ready]);

  // Raw-HTML slides (Sabah 88 / Sandakan / Cash Sweep) are re-inserted by React
  // during hydration, so write the snapshot values into them here as well.
  useEffect(() => {
    const root = track.current;
    if (!root) return;
    const cards = snap.cards || {};
    for (const [cls, vals] of Object.entries(cards)) {
      for (const card of Array.from(root.querySelectorAll(".card.outer-box." + cls + ":not(.mkt-past)"))) {
        // A snapshot that is one draw behind must never drag the card - and its
        // date - back to the older result. This write had no such rule, which is
        // how a live card flipped to yesterday and back during a draw.
        const dateEl = card.querySelector('[data-id="date"]');
        const curDate = dateEl ? (dateEl.textContent || "").trim() : "";
        const curDay = dateScore(curDate);
        const inDay = dateScore(vals.date);
        if (inDay && curDay && inDay < curDay) continue;
        for (const [id, v] of Object.entries(vals)) {
          if (!v || /^----+$/.test(v) || v === "-") continue; // never blank a value
          const el = card.querySelector('[data-id="' + id + '"]');
          if (el && (el.textContent || "").trim() !== v && copyMayWrite(el, vals.date, curDate)) {
            el.textContent = v;
            el.classList.remove("live-pending");
          }
        }
      }
    }
    const ok = (v?: string) => !!v && !/^----+$/.test(v);
    const put = (card: Element, id: string, v?: string, copyDate?: string) => {
      if (!ok(v)) return;
      const el = card.querySelector('[data-id="' + id + '"]');
      const cardDate = card.querySelector('[data-id="date"]');
      const currentDate = cardDate ? (cardDate.textContent || "").trim() : "";
      if (el && (el.textContent || "").trim() !== v && copyMayWrite(el, copyDate, currentDate)) {
        el.textContent = v as string;
        el.classList.remove("live-pending");
      }
    };
    const writeSix = (baseId: string, m: { main: string; subs?: Record<string, string> } | null | undefined, jp: Record<string, string> | null | undefined, copyDate?: string) => {
      for (const card of Array.from(root.querySelectorAll('[id="' + baseId + '"]'))) {
        if (!m) continue;
        put(card, "six_main", m.main, copyDate);
        for (const n of [2, 3, 4, 5]) {
          const a = m.subs?.["six_" + n + "a"], b = m.subs?.["six_" + n + "b"];
          if (!ok(a) && !ok(b)) continue;
          put(card, "six_" + n, (ok(a) ? a : "----") + " or " + (ok(b) ? b : "----"), copyDate);
        }
      }
      for (const card of Array.from(root.querySelectorAll('[id="' + baseId + '-jp"]'))) {
        if (jp) {
          for (const [id, v] of Object.entries(jp)) put(card, id, v, copyDate);
        } else {
          // No settled jackpot for this draw: clear the card instead of leaving
          // the previous draw's pool and grand prize under today's date.
          for (const id of ["jp7_pool", "jp7_grand"]) {
            const el = card.querySelector('[data-id="' + id + '"]');
            if (el) el.textContent = "----";
          }
        }
      }
    };
    writeSix("table-14-2026-09-06-6d", snap.gd6, snap.gdjp7, snap.cards?.["table-13"]?.date);
    writeSix("table-18-2026-09-06-6d", snap.nine6, snap.nineJp, snap.cards?.["table-17"]?.date);
    let rankFrame = 0;
    const markRanks = () => {
      if (rankFrame) cancelAnimationFrame(rankFrame);
      rankFrame = requestAnimationFrame(() => {
        rankFrame = 0;
        for (const cls of SPECIAL_PRIZE_MARK_CLASSES) {
          for (const card of Array.from(root.querySelectorAll(".card.outer-box." + cls + ":not(.mkt-past)"))) {
            markSpecialPrizeCells(card, snap.cards?.[cls]);
          }
        }
      });
    };
    markRanks();
    const rankObserver = new MutationObserver(markRanks);
    rankObserver.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-prize-rank"] });
    return () => {
      rankObserver.disconnect();
      if (rankFrame) cancelAnimationFrame(rankFrame);
    };
  }, [snap, pages, ready]);
  const start = useRef<{ x: number; y: number } | null>(null);
  const horizontalCard = useRef<HTMLElement | null>(null);
  const horizontalCardLeft = useRef(0);
  const settleTimer = useRef<number | null>(null);
  const lastIdx = useRef(-1);
  const dispatchIdx = (el: HTMLDivElement) => {
    const idx = nearestSlideIndex(el);
    const previous = activeIndexRef.current;
    if (idx !== previous) {
      for (let i = 0; i < el.children.length; i++) {
        if (Math.abs(i - previous) > 1 || Math.abs(i - idx) <= 1) continue;
        const slide = el.children[i];
        for (const card of Array.from(slide.querySelectorAll(".card.outer-box"))) rememberCardDom(card);
      }
      activeIndexRef.current = idx;
      setActiveIndex(idx);
    }
    // Swiping to the next game anchors its current result at 1st Prize.
    if (idx !== lastIdx.current) {
      const first = lastIdx.current < 0;
      lastIdx.current = idx;
      scrollToFirstPrize(el, idx, first ? "auto" : "smooth");
    }
    window.dispatchEvent(new CustomEvent("mktpager", { detail: { index: idx } }));
  };
  const moved = useRef(false);
  /** Move the swipe track to a slide without a reload (used by the game icons). */
  const goToIndex = (el: HTMLDivElement, i: number) => {
    const max = Math.max(0, pages.length - 1);
    el.scrollLeft = slideStart(el, Math.max(0, Math.min(i, max)));
    dispatchIdx(el);
  };
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let placedWidth = -1;
    // While the page is still settling its width, the slide index flickers;
    // acting on that was what scrolled the page under the user's finger.
    const startedAt = Date.now();
    /**
     * Put the track on the slide this page is for.
     *
     * Inside the app the whole site is hidden while the first page is open, so
     * the track has no layout when this runs. Bailing out there (what it used
     * to do) meant it never tried again, so every game page stayed on the first
     * slide - Magnum - whichever icon was tapped. Wait for the track instead,
     * and re-place it when the width really changes (rotation, resize).
     */
    const place = () => {
      if (el.getClientRects().length === 0 || el.clientWidth === 0) return false;
      if (el.clientWidth !== placedWidth) {
        placedWidth = el.clientWidth;
        el.scrollLeft = slideStart(el, Math.max(0, Math.min(idx, pages.length - 1)));
      }
      dispatchIdx(el);
      return true;
    };
    place();
    const timers = [50, 150, 350, 700, 1400].map((ms) => window.setTimeout(place, ms));
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(place) : null;
    mo?.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(place) : null;
    ro?.observe(el);
    let raf = 0;
    const settle = () => {
      if (!el.clientWidth) return;
      const target = slideStart(el, nearestSlideIndex(el));
      if (Math.abs(el.scrollLeft - target) > 1) {
        el.scrollTo({ left: target, behavior: "smooth" });
      }
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        dispatchIdx(el);
        if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
        settleTimer.current = window.setTimeout(settle, 160);
      });
    };
    el.addEventListener("scroll", onScroll);
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      mo?.disconnect();
      ro?.disconnect();
      el.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
      if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /*
   * Follow the game the route asks for.
   *
   * Tapping a second game from the app's first page re-renders this component
   * with a new route but the same DOM, so the track stayed on the slide the
   * reader had swiped to - tap Toto and land on the game you were on before
   * going home (reported 17 Oct 2026). This moves it whenever the game does.
   */
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    activeIndexRef.current = idx;
    setActiveIndex((current) => (current === idx ? current : idx));
    let timer = 0;
    const put = () => {
      if (!el.getClientRects().length || !el.clientWidth) return false;
      const want = slideStart(el, Math.max(0, Math.min(idx, pages.length - 1)));
      if (Math.abs(el.scrollLeft - want) > 2) el.scrollLeft = want;
      dispatchIdx(el);
      return true;
    };
    if (!put()) timer = window.setTimeout(put, 200);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, pages.length]);

  // Tapping a game logo switches the slide directly instead of reloading.
  // Registered even while the track is off screen (desktop width), so a resize
  // down to phone width cannot leave the icons doing nothing.
  useEffect(() => {
    const onGo = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (!d || typeof d.index !== "number") return;
      /*
       * The app's first page covers the site, so the track has no width at the
       * moment this tap is handled. Wait for it to be laid out again instead of
       * dropping the request - dropping it is why tapping the game whose route
       * we were already on left the pager on the slide the reader had swiped to.
       */
      let tries = 0;
      const run = () => {
        const el = track.current;
        if (el && el.getClientRects().length) { goToIndex(el, d.index); return; }
        if (++tries > 20) return;
        window.setTimeout(run, 50);
      };
      run();
    };
    window.addEventListener("mktpager-go", onGo);
    return () => window.removeEventListener("mktpager-go", onGo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    start.current = { x: t.clientX, y: t.clientY };
    moved.current = false;
    const target = e.target instanceof Element ? e.target : null;
    const body = target?.closest<HTMLElement>(".card-body") || null;
    horizontalCard.current = body && body.scrollWidth > body.clientWidth + 1 ? body : null;
    horizontalCardLeft.current = horizontalCard.current?.scrollLeft || 0;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    moved.current = true;
    if (!start.current) return;
    const t = e.touches[0];
    const dx = t.clientX - start.current.x;
    const dy = t.clientY - start.current.y;
    if (Math.abs(dx) <= 8 || Math.abs(dx) <= Math.abs(dy)) return;
    e.preventDefault();
    if (horizontalCard.current && Math.abs(dx) <= 72) {
      horizontalCard.current.scrollLeft = horizontalCardLeft.current - dx;
    }
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (!start.current) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.current.x;
    const dy = t.clientY - start.current.y;
    const ownsHorizontalGesture = !!horizontalCard.current;
    start.current = null;
    horizontalCard.current = null;
    if (ownsHorizontalGesture && Math.abs(dx) <= 72) return;
    if (Math.abs(dx) < 40 || Math.abs(dy) > Math.abs(dx)) return;
    const el = track.current;
    if (!el) return;
    const current = nearestSlideIndex(el);
    const next = Math.max(0, Math.min(pages.length - 1, current + (dx < 0 ? 1 : -1)));
    el.scrollTo({ left: slideStart(el, next), behavior: "smooth" });
  };
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const stopBrowserBackSwipe = (event: TouchEvent) => {
      if (!start.current || horizontalCard.current || !event.touches[0]) return;
      const dx = event.touches[0].clientX - start.current.x;
      const dy = event.touches[0].clientY - start.current.y;
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) event.preventDefault();
    };
    el.addEventListener("touchmove", stopBrowserBackSwipe, { passive: false });
    return () => el.removeEventListener("touchmove", stopBrowserBackSwipe);
  }, []);
  /*
   * The swipe track is only as tall as the game being shown.
   *
   * Every slide is `flex: 0 0 100%` in a flex row, so the container was as tall
   * as the TALLEST slide - and with align-items: stretch so was every other
   * slide. On a phone that made the home page 2,743px tall while the Magnum card
   * ended at 888px: about 800px of empty paper between the last number and the
   * footer, and on some games more (measured 16 Oct 2026 at 390px). The track
   * now follows the active slide, and a ResizeObserver keeps it in step so a
   * card that grows while its draw is publishing still fits.
   */
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const slides = Array.from(el.children) as HTMLElement[];
    if (!slides.length) return;
    /*
     * Measured from the scroll position, not from the pager's index: a real
     * swipe and a programmatic scroll both move the track, and only one of them
     * is guaranteed to update the index in time. The track is only as tall as
     * the slide the reader is actually on.
     */
    const sync = () => {
      const left = el.scrollLeft;
      let nearest = slides[0];
      for (const s of slides) if (Math.abs(s.offsetLeft - left) < Math.abs(nearest.offsetLeft - left)) nearest = s;
      const h = nearest.getBoundingClientRect().height;
      if (h > 0) el.style.height = h + "px";
    };
    sync();
    const ro = new ResizeObserver(sync);
    for (const s of slides) ro.observe(s);
    el.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      el.style.height = "";
    };
  }, [idx, ready]);

  return (
    <div ref={track} className="mkt-pager-track"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={() => { start.current = null; horizontalCard.current = null; }}
      style={{ display: "flex", overflowX: "auto", overflowY: "hidden", scrollSnapType: "none", overscrollBehaviorX: "contain", touchAction: "pan-y", WebkitOverflowScrolling: "touch", alignItems: "flex-start" }}>
      {pages.map((pg, i) => (
        <div key={pg.title} className="mkt-past-scope" style={{ flex: "0 0 100%", width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", padding: "4px 2px 24px" }}>
          {(!ready && i !== idx) || (ready && Math.abs(i - activeIndex) > 1) ? null : (
          <>
          {showPast && pg.slug ? (
            <GamePastFilter
              slug={pg.slug}
              name={pg.title}
              kind={pg.kh ? "kh" : "my"}
              pageIndex={i}
            />
          ) : null}
          {(() => {
            const items: LotteryCardData[] = [];
            for (const id of pg.ids || []) {
              const card = byId.get(id);
              if (!card) continue;
              const { result, jp, sixPlus } = splitSixCard(card);
              items.push(result);
              // The Nine Lotto 6+1D board reads directly under its 6D result,
              // above the 6D JP (Super Jackpot) card.
              if (sixPlus) items.push(sixPlus);
              if (jp) items.push(jp);
            }
            return items.map((card) => {
              const overrides = overridesFor(snap, card.id, card.cardCls);
              const values = {
                ...(overrides.values || {}),
                ...embeddedSixValues(snap, card.id),
              };
              const props = Object.keys(values).length ? { ...overrides, values } : overrides;
              return / six-jp$| six-one$/.test(card.cardCls) ? (
                <div key={card.id} className="mt-3">
                  <LotteryCard card={card} {...props} hideLogo={hideLogos} copyAt={snap.at} />
                </div>
              ) : (
                <LotteryCard key={card.id} card={card} {...props} hideLogo={hideLogos} copyAt={snap.at} />
              );
            });
          })()}
          </>
          )}
        </div>
      ))}
    </div>
  );
}








