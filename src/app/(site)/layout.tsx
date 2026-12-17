import type { Metadata, Viewport } from "next";
import PWARegister from "../../components/PWARegister";
import NoticeBar from "../../components/NoticeBar";
import TopBanner from "../../components/TopBanner";
import SiteCustomizer from "../../components/SiteCustomizer";
import AppTools from "../../components/AppTools";
import AppHomeGate from "../../components/AppHomeGate";
import AppRuntimeGate from "../../components/AppRuntimeGate";
import LiveHighlight from "../../components/LiveHighlight";
import { getSnapshotForRender } from "../../lib/live-snapshot";
import LiveSnapshotProvider, { type SnapValue } from "../../components/LiveSnapshotProvider";
import "../vendor/bootstrap.min.css";
import "../vendor/font-awesome-subset.css";
import "../vendor/theme-style.css";

const ASSET = "/sites/mkt88/app";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.mkt88.my"),
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
  title: "Live 4D Results Malaysia, Singapore & Cambodia | MKT88",
  description: "Live Magnum, Da Ma Cai, Sports Toto, Singapore 4D, Sabah 88, Sandakan, Cash Sweep, Grand Dragon, Nine Lotto, Perdana and Lucky HariHari results, plus past draws and number history.",
  applicationName: "MKT88 4D",
  openGraph: {
    type: "website",
    siteName: "MKT88 4D",
    url: "/",
    title: "Live 4D Results Malaysia, Singapore & Cambodia | MKT88",
    description: "Fast live 4D results, past draws, number history and draw tools for Malaysia, Singapore and Cambodia.",
    images: [{ url: ASSET + "/logo-mkt88.webp?v=4", alt: "MKT88" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Live 4D Results | MKT88",
    description: "Live 4D results, past draws and number history.",
    images: [ASSET + "/logo-mkt88.webp?v=4"],
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "MKT88 4D", statusBarStyle: "default" },
  other: {
    "google-adsense-account": "ca-pub-3670692731712446",
  },
  icons: {
    icon: [
      { url: ASSET + "/favicon.ico", sizes: "any" },
      { url: ASSET + "/mkt88-app-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: ASSET + "/mkt88-app-icon-512.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = { themeColor: "#1633c7", width: "device-width", initialScale: 1, viewportFit: "cover" };

/*
 * Pages are cached at the edge for a few seconds instead of being rebuilt for
 * every visitor. Nothing user-specific is rendered here any more - whether
 * someone is in the app is decided in the page itself - so one cached copy is
 * correct for everybody, and the app stops waiting 4-6 seconds for a cold
 * server (measured 4 Oct 2026).
 *
 * That caching only works if the render itself never waits on the network, so
 * the snapshot comes from getSnapshotForRender() - see live-snapshot.ts. It had
 * been getSnapshot(), which runs the operator sweep whenever the in-memory copy
 * has lapsed; that made every request a cache MISS and put 1-5 seconds in front
 * of the app's first byte (measured 11 Oct 2026).
 *
 * The numbers stay live: the page corrects itself from /api/home-live on its
 * first tick, and that endpoint is deliberately cached for about a second.
 */
export const revalidate = 5;

/**
 * Boot script (runs while the HTML is still parsing, before the app's JS):
 * it asks the pre-warmed snapshot for the current numbers and writes them into
 * the cards straight away, so a visitor sees the latest draw immediately
 * instead of waiting for the framework to hydrate and fetch.
 */
const BOOT_SCRIPT = `
(function(){
  var __mktPath = location.pathname || '';
  // Which of the three languages in the markup to show - and what to tell the
  // browser and Google this page is written in.
  //
  // <html lang> was hard-coded to "zh" while the page is mostly English, which
  // mispronounces the page in a screen reader and mislabels it for search. And
  // because data-lang was only set once React had hydrated, every page showed
  // all three languages at once for the first moment. Both are settled here,
  // before the first paint. The rule matches detectLang() in src/lib/i18n.ts:
  // the reader's own pick, else the phone's language, else English.
  try {
    var __mktLang = '';
    try { __mktLang = window.localStorage.getItem('mkt_lang') || ''; } catch (e) {}
    if (__mktLang !== 'en' && __mktLang !== 'ms' && __mktLang !== 'zh') {
      var __mktN = String(navigator.language || '').toLowerCase();
      __mktLang = __mktN.indexOf('zh') === 0 ? 'zh' : __mktN.indexOf('ms') === 0 ? 'ms' : 'en';
    }
    document.documentElement.setAttribute('data-lang', __mktLang);
    document.documentElement.lang = __mktLang;
  } catch (e) {}
  // The installed app needs these on <body> before the first paint, so its main
  // screen is up and the results page never shows first. It is done here rather
  // than on the server so that one cached copy of the page suits everybody.
  var __mktApp = /MKT88Android|Capacitor|Android.*; wv\\)/i.test(navigator.userAgent || '');
  if (__mktApp) {
    /*
     * Remove a worker left by an older app launch before it can intercept the
     * next navigation. WebView cache clearing does not remove Cache Storage or
     * a Service Worker registration, and an old worker can otherwise keep
     * serving HTML whose JavaScript chunks no longer exist.
     */
    try {
      if (navigator.serviceWorker) {
        navigator.serviceWorker.getRegistrations().then(function(rs){
          return Promise.all(rs.map(function(r){ return r.unregister(); }));
        }).catch(function(){});
      }
      if (window.caches) {
        caches.keys().then(function(keys){
          return Promise.all(keys.map(function(k){ return caches.delete(k); }));
        }).catch(function(){});
      }
    } catch (e) {}
    // The admin pages stay uncovered: the first page is an overlay, and on
    // /admin/login it sat on top of the password box (reported 15 Oct 2026).
    // No regex here: this script lives inside a template literal, which eats
    // the backslashes and leaves "Invalid regular expression flags" (this broke
    // every page for a few hours on 15 Oct 2026).
    // The first page is the app's home screen, so it only covers the home
    // route. It used to cover every route, so a tap made before React
    // hydrated - a plain link by then, which does a full page load - landed
    // on the game and this screen covered it again; that is why a tile needed
    // several taps before the page stayed up.
    var __mktHome = __mktPath === '/' || __mktPath === '' || __mktPath === '/app';
    document.body.className += ' mkt-in-app' + (__mktHome && __mktPath.indexOf('/admin') !== 0 ? ' mkt-home-open' : '');
    /*
     * The WebView can change history without giving AppHome a new pathname
     * render. Keep the first-page layer tied to the real URL as a fallback, so
     * it can never cover the game or history page after a client-side route
     * change.
     */
    function __mktSyncHomeLayer() {
      var path = location.pathname || '';
      if (path !== '/' && path !== '') {
        document.body.classList.remove('mkt-home-open');
        document.body.classList.remove('mkt-boot-wait');
      }
    }
    window.addEventListener('popstate', __mktSyncHomeLayer);
    setInterval(__mktSyncHomeLayer, 100);
    /*
     * Before AppHome has hydrated, Next may still intercept a tile tap and
     * change the URL without closing the server-rendered home overlay. There
     * is no React state yet to close it. Force the ordinary document
     * navigation for that first tap; once hydrated, AppHome handles the tap.
     */
    document.addEventListener('click', function (e) {
      if (window.__mktGoHome) return;
      var t = e.target;
      var tile = t && t.closest ? t.closest('.mkt-app-home a[href^="/"]') : null;
      var button = t && t.closest ? t.closest('.mkt-app-home button.mkt-press') : null;
      if (!tile && !button) return;
      e.preventDefault();
      e.stopPropagation();
      var native = window.mktNative;
      var href = tile ? tile.getAttribute('href') : button ? '/4dresults' : '';
      if (!href) return;
      if (native && typeof native.navigate === 'function') native.navigate(href);
      else window.location.assign(href);
    }, true);
    document.addEventListener('click', function (e) {
      if (window.__mktLiveReady) return;
      var t = e.target;
      var tile = t && t.closest ? t.closest('a[data-mkt-game-refresh]') : null;
      var native = window.mktNative;
      if (!tile || !native || typeof native.refresh !== 'function') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      native.refresh(tile.getAttribute('href') || window.location.href);
    }, true);
    /*
     * The pages behind the tiles are prefetched by the router once React has
     * hydrated (see AppHome). Doing it here as well fired fifteen document
     * prefetches at launch and a tap that came while they were still running
     * waited behind them - measured 3.6s against 0.1s without them.
     */
  }
  if (__mktApp) {
    /*
     * Result numbers are tappable before React has attached AppTools. The old
     * handler only existed after hydration, so a quick tap on a visible number
     * did nothing. Handle the app's primary number-history action here too.
     */
    document.addEventListener('click', function (e) {
      var t = e.target;
      var cell = t && t.closest ? t.closest('.lottery-number,.lottery-prize-number') : null;
      if (!cell || cell.closest('a')) return;
      var num = (cell.textContent || '').replace(/[^0-9]/g, '');
      if (num.length !== 4) return;
      e.preventDefault();
      var native = window.mktNative;
      if (native && typeof native.navigate === 'function') native.navigate('/number-history?num=' + num);
      else window.location.assign('/number-history?num=' + num);
    }, true);
  }
  // The app home has no result cards to keep live. Starting the card writer,
  // MutationObserver and background polling there competed with the first tap
  // on slower phones. The game page runs this work after the navigation.
  if (__mktApp && __mktHome) {
    window.__MKT_BOOT__ = true;
    return;
  }
  if (__mktPath.indexOf('/past-results') === 0) { window.__MKT_BOOT__ = true; return; }
  window.__MKT_BOOT__ = true;
  var changed = false;
  function txt(el, v){ if(!el || v === undefined || v === null || v === "") return; var id = el.getAttribute ? (el.getAttribute("data-id") || "") : ""; if(/^six_/.test(id) && /^----+$/.test(String(v).trim())) return; if((el.textContent||"").trim() !== v){ el.textContent = v; changed = true; } if(el.classList.contains("live-pending")){ el.classList.remove("live-pending"); changed = true; } }
  function zodiacPic(v){
    var key = String(v || "").trim().toLowerCase();
    var files = { rat:"rat", ox:"ox", tiger:"tiger", rabbit:"rabbit", dragon:"dragon", snake:"snake", horse:"horse", goat:"goat", sheep:"goat", monkey:"monkey", rooster:"rooster", chicken:"rooster", dog:"dog", boar:"boar", pig:"boar" };
    return "/sites/mkt88/app/theme-assets/images/zodiac/" + (files[key] || "empty") + ".png";
  }
  // Draw dates arrive as dd-mm-yyyy (or yyyy-mm-dd). A source that is one draw
  // behind must never drag a card back: that is what made the numbers flicker
  // between today's result and yesterday's.
  function dayOf(v){ var s = String(v || ""); var m = /(\d{2})-(\d{2})-(\d{4})/.exec(s); if(m) return Date.UTC(+m[3], +m[2]-1, +m[1]); var m2 = /(\d{4})-(\d{2})-(\d{2})/.exec(s); return m2 ? Date.UTC(+m2[1], +m2[2]-1, +m2[3]) : 0; }
  function isOlderSet(card, vals){
    var dEl = card.querySelector('[data-id="date"]');
    var cur = dEl ? (dEl.textContent || "").trim() : "";
    var inD = dayOf(vals && vals.date), cuD = dayOf(cur);
    return !!(inD && cuD && inD < cuD);
  }
  // The newest draw ever shown for each card.
  //
  // Comparing only against the text in the card was not enough: while the date
  // cell is momentarily empty the comparison is skipped, and that is exactly the
  // gap an older board slipped through - which is how a live card flipped to
  // yesterday and back. This remembers the newest draw per card for the life of
  // the page, so an older board is refused no matter what the card currently
  // shows.
  var newestDay = {};
  var SPECIAL_RANK_CLASSES = ["table-1", "table-6", "table-8", "table-10", "table-13", "table-15", "table-16", "table-17"];
  var SPECIAL_RANKS = ["1ST", "2ND", "3RD"];
  function prizeNumber(v){
    var m = String(v || "").match(/[0-9]{4}/);
    return m ? m[0] : "";
  }
  function markSpecialPrizeRanks(card, flags, from){
    if(!card || !card.classList) return;
    var enabled = false;
    for(var ci=0; ci<SPECIAL_RANK_CLASSES.length; ci++){
      if(card.classList.contains(SPECIAL_RANK_CLASSES[ci])){ enabled = true; break; }
    }
    var tables = card.querySelectorAll("table");
    if(!enabled || !tables[0] || !tables[1]) return;
    var cells = Array.prototype.slice.call(tables[1].querySelectorAll("td.lottery-number"), 0, 13);
    var prizeCells = Array.prototype.slice.call(tables[0].querySelectorAll("td.lottery-prize-number"), 0, 3);
    var ids = ["first_prize", "second_prize", "third_prize"];
    var prize = ids.map(function(id, i){
      var el = card.querySelector('[data-id="' + id + '"]');
      return prizeNumber(el ? el.textContent : (prizeCells[i] ? prizeCells[i].textContent : ""));
    });
    if(!prize.every(function(v){ return /^[0-9]{4}$/.test(v); }) || new Set(prize).size !== 3){
      for(var rc=0; rc<cells.length; rc++) cells[rc].removeAttribute("data-prize-rank");
      return;
    }
    var special = cells.map(function(cell){ return prizeNumber(cell.textContent) || (cell.textContent || "").trim(); });
    var ranked = {};
    var used = new Set();
    function blankOrPromoted(index, rank){
      var v = special[index];
      return !!v && (v === prize[rank] || /^[-*]+$/.test(v));
    }
    function add(index, rank){
      var alreadyRanked = false;
      Object.keys(ranked).forEach(function(key){ if(ranked[key] === SPECIAL_RANKS[rank]) alreadyRanked = true; });
      if(index < 0 || index >= cells.length || used.has(index) || alreadyRanked || !blankOrPromoted(index, rank)) return;
      ranked[index] = SPECIAL_RANKS[rank];
      used.add(index);
    }
    for(var ri=0; ri<3; ri++){
      var raw = String((flags && (flags["__prizeSpecial" + (ri + 1)] || flags["__prizeLetter" + (ri + 1)])) || "").toUpperCase();
      var li = "ABCDEFGHIJKLM".indexOf(raw);
      var ni = Number(raw);
      if(li >= 0) add(li, ri);
      else if(Number.isInteger(ni) && ni >= 1 && ni <= 13) add(ni - 1, ri);
    }
    for(var fi=0; fi<3; fi++){
      var letter = String((from && from[fi]) || "").toUpperCase();
      var fli = "ABCDEFGHIJKLM".indexOf(letter);
      if(fli >= 0) add(fli, fi);
    }
    for(var mi=0; mi<3; mi++){
      for(var sj=0; sj<special.length; sj++){
        if(!used.has(sj) && special[sj] === prize[mi]){ add(sj, mi); break; }
      }
    }
    for(var bi=0; bi<3; bi++){
      for(var bj=0; bj<special.length; bj++){
        if(!used.has(bj) && blankOrPromoted(bj, bi)){ add(bj, bi); break; }
      }
    }
    for(var xi=0; xi<cells.length; xi++){
      if(ranked[xi]) cells[xi].setAttribute("data-prize-rank", ranked[xi]);
      else cells[xi].removeAttribute("data-prize-rank");
    }
  }
  function markAllSpecialPrizeRanks(){
    for(var ci=0; ci<SPECIAL_RANK_CLASSES.length; ci++){
      var cls = SPECIAL_RANK_CLASSES[ci];
      var cards = document.querySelectorAll(".card.outer-box." + cls + ":not(.mkt-past)");
      for(var ni=0; ni<cards.length; ni++){
        markSpecialPrizeRanks(cards[ni], snap && snap.cards ? snap.cards[cls] : null);
      }
    }
  }
  window.__MKT_MARK_RANKS__ = markAllSpecialPrizeRanks;
  function applyCards(cards){
    Object.keys(cards || {}).forEach(function(cls){
      var vals = cards[cls] || {};
      var inD = dayOf(vals && vals.date);
      if (inD && newestDay[cls] && inD < newestDay[cls]) return;
      if (inD && (!newestDay[cls] || inD > newestDay[cls])) newestDay[cls] = inD;
      var nodes = document.querySelectorAll(".card.outer-box." + cls + ":not(.mkt-past)");
      for (var i = 0; i < nodes.length; i++){
        if(isOlderSet(nodes[i], vals)) continue;
        var __dEl = nodes[i].querySelector('[data-id="date"]');
        var __cardDate = __dEl ? (__dEl.textContent || "").trim() : "";
        var __rnEl = nodes[i].querySelector('[data-id="draw_no"]');
        var __cardNo = __rnEl ? (__rnEl.textContent || "").trim() : "";
        var __nextDay = dayOf(vals.date), __cardDay = dayOf(__cardDate);
        var __nextNo = vals.draw_no && !dot(vals.draw_no) ? String(vals.draw_no).trim() : "";
        var __cardNoText = __cardNo && !dot(__cardNo) ? __cardNo : "";
        var __newDraw = (!!__nextDay && !!__cardDay && __nextDay > __cardDay)
          || (!!__nextNo && !!__cardNoText && __nextNo !== __cardNoText);
        if(__newDraw) clearResultCells(nodes[i]);
        Object.keys(vals).forEach(function(id){
          var v = vals[id];
          if(v === undefined || v === null || v === "" || v === "-") return;
          var el = nodes[i].querySelector('[data-id="' + id + '"]');
          if(phoneOwnsCell(el, vals.date, __cardDate)) return;   // the phone's own board stands
          if(id === "zodiac" && el && el.tagName === "IMG"){ var zp = zodiacPic(v); if(el.getAttribute("src") !== zp){ el.setAttribute("src", zp); changed = true; } return; }
          txt(el, v);
        });
        if(cls === "table-6" && vals.date && __cardDate && vals.date !== __cardDate && !Object.prototype.hasOwnProperty.call(vals, "zodiac")){
          var zi = nodes[i].querySelector('img[data-id="zodiac"]');
          if(zi) zi.setAttribute("src", zodiacPic(""));
        }
        markSpecialPrizeRanks(nodes[i], vals);
      }
    });
  }
  function maskAncientCards(){
    var cards = document.querySelectorAll(".card.outer-box[id]:not(.mkt-past)");
    for(var ci=0; ci<cards.length; ci++){
      var dEl = cards[ci].querySelector('[data-id="date"]');
      var d = dayOf(dEl ? (dEl.textContent || "").trim() : "");
      if(!d || Date.now() - d <= 14 * 86400000) continue;
      var cells = cards[ci].querySelectorAll("[data-id], .lottery-prize-number, .lottery-number");
      for(var ce=0; ce<cells.length; ce++){
        var k = cells[ce].getAttribute("data-id") || "";
        var v = (cells[ce].textContent || "").trim();
        if(k === "date" || k === "draw_no" || /^[0-9]{3,6}$/.test(v)){
          if(!cells[ce].hasAttribute("data-mkt-orig")) cells[ce].setAttribute("data-mkt-orig", v);
          cells[ce].textContent = "…";
        }
      }
    }
  }
  function dot(v){ return !v || v.indexOf("----") === 0; }
  function clearResultCells(card){
    var cells = card.querySelectorAll("td.lottery-prize-number, td.lottery-number, [data-id^='six_'], [data-id*='jackpot']");
    for(var i=0; i<cells.length; i++){
      var cur = (cells[i].textContent || "").trim();
      if(!cur || cur === "+") continue;
      cells[i].textContent = "----";
      cells[i].classList.remove("live-pending");
      cells[i].removeAttribute("data-letter");
      cells[i].removeAttribute("data-prize-rank");
      cells[i].removeAttribute("data-jp-stale");
    }
  }
  // 6D 2nd-5th rows read as "<first half> or <second half>".
  function sixText(card, subs){
    if(!card || !subs) return;
    for(var n=2;n<=5;n++){
      var a = subs["six_" + n + "a"], b = subs["six_" + n + "b"];
      var ad = !a || /^----+$/.test(String(a).trim()), bd = !b || /^----+$/.test(String(b).trim());
      if(ad && bd) continue;
      txt(card.querySelector('[data-id="six_' + n + '"]'), (ad ? "----" : a) + " or " + (bd ? "----" : b));
    }
  }
  /*
   * A cell a phone-side source has written holds the operator's own board - for
   * HariHari the only reading there is, because its API blocks our server. Such
   * a cell must not be undone by a copy of the snapshot, however fresh that copy
   * is: measured 15 Oct 2026, the copy is rebuilt every second with yesterday's
   * HariHari draw still in it, and it put that date and those numbers back over
   * the live ones every time. A copy for a NEWER draw is the one exception - the
   * previous draw's numbers then have to go. A cell nobody wrote has no mark, so
   * the clearing the page does today still happens exactly as it did.
   */
  function phoneOwnsCell(el, copyDate, cardDate){
    if(!el || !el.getAttribute) return false;
    var at = Number(el.getAttribute("data-live-at") || 0);
    if(!at) return false;
    var copyDay = dayOf(copyDate), cardDay = dayOf(cardDate);
    if(copyDay && cardDay && copyDay > cardDay) return false;
    return true;
  }
  function applySet(card, set){
    if(!card || !set || !set.prize) return;
    var dateEl = card.querySelector('[data-id="date"]');
    var curDate = dateEl ? (dateEl.textContent || "").trim() : "";
    if(isOlderSet(card, set)) return;   // stale source: keep the newer draw on screen
    var newDraw = (!!set.date && set.date !== curDate)
      || (!!set.drawNo && !!curDrawNo && set.drawNo !== curDrawNo);
    if(newDraw) clearResultCells(card);
    function put(el, v){
      if(!el || v === undefined || v === null) return;
      if(dot(v) && !newDraw) return;          // an older draw never blanks a value
      if(phoneOwnsCell(el, set.date, curDate)) return;   // the phone's own board stands
      txt(el, v === "" ? "----" : v);         // a new draw shows what is still pending as "----"
    }
    var tables = card.querySelectorAll("table");
    var rows = tables[0] ? tables[0].querySelectorAll("tr") : [];
    (set.prize || []).forEach(function(v, i){
      var row = rows[i]; if(!row) return;
      var td = row.querySelector("td.lottery-prize-number");
      // Which special column the prize came from, drawn by CSS in front of the
      // number - the cell's text stays the plain number (same as Grand Dragon).
      if(td){
        var L = String(((set.from||[])[i])||"").trim().toUpperCase();
        // No backslash escapes here: this script lives inside a template
        // literal, which eats "\d" and left a regex that matched nothing - so
        // every prize cell had its letter removed again (found 7 Oct 2026).
        var num = String(v||"").trim();
        var isNumber = num.length >= 3 && num.length <= 6 && !/[^0-9]/.test(num);
        if(/^[A-W]$/.test(L) && isNumber) td.setAttribute("data-letter", L);
        else td.removeAttribute("data-letter");
      }
      put(td, v);
    });
    if(tables[1]){ var sp = tables[1].querySelectorAll("td.lottery-number"); (set.special || []).forEach(function(v, i){ if(sp[i]) put(sp[i], v); }); }
    if(tables[2]){ var cn = tables[2].querySelectorAll("td.lottery-number"); (set.cons || []).forEach(function(v, i){ if(cn[i]) put(cn[i], v); }); }
    if(set.date) txt(card.querySelector('[data-id="date"]'), set.date);
    if(set.drawNo) txt(card.querySelector('[data-id="draw_no"]'), set.drawNo);
    markSpecialPrizeRanks(card, null, set.from || []);
  }
  function applyCambodia(j){
    if(!j) return;
    [["15:30","1530"],["19:30","1930"]].forEach(function(pair){
      var t = pair[0], sfx = pair[1];
      var pid = "table-16-2026-09-06-" + sfx, hid = "table-15-2026-09-06-" + sfx;
      var p = j.perdana && j.perdana[t];
      if(p){ var pcs = document.querySelectorAll('[id="' + pid + '"]'); for(var i=0;i<pcs.length;i++) applySet(pcs[i], p); }
      var h = j.hari && j.hari[t];
      if(h){
        var hcs = document.querySelectorAll('[id="' + hid + '"]');
        if(h.set){ for(var k=0;k<hcs.length;k++) applySet(hcs[k], h.set); }
        // 6D numbers / jackpot are written even when only that part is known.
        if(h.six){
          var sixCards = document.querySelectorAll('[id="' + hid + '-6d"]');
          for(var s2=0;s2<sixCards.length;s2++){
            var sixCardDate = sixCards[s2].querySelector('[data-id="date"]');
            var sixNextDay = dayOf(h.set && h.set.date);
            var sixCurrentDay = dayOf(sixCardDate ? sixCardDate.textContent : "");
            if(sixNextDay && sixCurrentDay && sixNextDay > sixCurrentDay) clearResultCells(sixCards[s2]);
            txt(sixCards[s2].querySelector('[data-id="six_main"]'), h.six.main);
            Object.keys(h.six.subs || {}).forEach(function(key){ txt(sixCards[s2].querySelector('[data-id="' + key + '"]'), h.six.subs[key]); });
            sixText(sixCards[s2], h.six.subs);
          }
        }
        if(h.jp){ for(var m=0;m<hcs.length;m++){ Object.keys(h.jp).forEach(function(key){ txt(hcs[m].querySelector('[data-id="' + key + '"]'), h.jp[key]); }); } }
      }
    });
    // Grand Dragon / Nine Lotto 6D: the 2nd-5th rows come from the official feed
    // and the jackpot pool lives on its own separate card.
    var sixPairs = [["gd6","gdjp7","table-14-2026-09-06-6d"],["nine6","nineJp","table-18-2026-09-06-6d"]];
    for(var sp2=0; sp2<sixPairs.length; sp2++){
      var sixKey = sixPairs[sp2][0], jpKey = sixPairs[sp2][1], baseId = sixPairs[sp2][2];
      var s6 = j[sixKey];
      if(s6){
        var sCards = document.querySelectorAll('[id="' + baseId + '"]');
        for(var sc=0; sc<sCards.length; sc++){
          var sixDateEl = sCards[sc].querySelector('[data-id="date"]');
          var sixNext = dayOf(s6.date);
          var sixCurrent = dayOf(sixDateEl ? sixDateEl.textContent : "");
          if(sixNext && sixCurrent && sixNext > sixCurrent) clearResultCells(sCards[sc]);
          if(s6.date) txt(sixDateEl, s6.date);
          txt(sCards[sc].querySelector('[data-id="six_main"]'), s6.main);
          sixText(sCards[sc], s6.subs);
        }
      }
      var jpObj = j[jpKey];
      if(jpObj){
        var jCards = document.querySelectorAll('[id="' + baseId + '-jp"]');
        for(var jc=0; jc<jCards.length; jc++){
          var jpDateEl = jCards[jc].querySelector('[data-id="date"]');
          var jpNext = dayOf(s6 && s6.date);
          var jpCurrent = dayOf(jpDateEl ? jpDateEl.textContent : "");
          if(jpNext && jpCurrent && jpNext > jpCurrent) clearResultCells(jCards[jc]);
          if(s6 && s6.date) txt(jpDateEl, s6.date);
          Object.keys(jpObj).forEach(function(k){ txt(jCards[jc].querySelector('[data-id="' + k + '"]'), jpObj[k]); });
        }
      }
    }
  }
  var snap = {};
  try { var el = document.getElementById("mkt-snapshot"); snap = el && el.textContent ? JSON.parse(el.textContent) : {}; } catch(e){ snap = {}; }
  window.__MKT_SNAP__ = snap;
  // Watch the 6D sub-prize cells: whatever writes them (React re-render or a
  // source that has no value), the current number is restored immediately.
  var sixObs = null;
  /**
   * The Grand Dragon 6+1D rows belong to this group too.
   *
   * React renders those two cells from the snapshot baked into the page, and on
   * a page whose snapshot was built while gdlotto was slow that is the "----"
   * placeholder - so the good value the writer had just put there was replaced
   * again and the pool and grand prize never showed on the website (reported
   * 6 and 7 Oct 2026). Same guard as the 6D rows: whatever React draws, the
   * real value is restored.
   */
  var JP7_IDS = ["jp7_pool", "jp7_grand"];
  var GUARDED = '[data-id^="six_"],[data-id="jp7_pool"],[data-id="jp7_grand"]';
  var watchedSix = new WeakSet();
  var liveTreeReady = false;
  function sixWant(el){
    if(!el || !el.getAttribute) return null;
    var id = el.getAttribute("data-id") || "";
    if(JP7_IDS.indexOf(id) >= 0){
      if(!snap || !snap.gdjp7) return null;
      var v7 = snap.gdjp7[id];
      return v7 && !/^----+$/.test(String(v7).trim()) ? String(v7) : null;
    }
    if(!/^six_/.test(id)) return null;
    var card = el.closest ? el.closest(".card") : null;
    var cid = card && card.id ? card.id : "";
    var t = cid.indexOf("-1930") > 0 ? "19:30" : cid.indexOf("-1530") > 0 ? "15:30" : "";
    var h = t && snap && snap.hari ? snap.hari[t] : null;
    if(h && h.six){
      var want = id === "six_main" ? h.six.main : (h.six.subs || {})[id];
      return want && !/^----+$/.test(String(want).trim()) ? String(want) : null;
    }
    // Grand Dragon / Nine Lotto 6D cards have no draw time in their id.
    var six = cid.indexOf("table-14") === 0 ? snap.gd6 : cid.indexOf("table-18") === 0 ? snap.nine6 : null;
    if(!six) return null;
    var w2 = id === "six_main" ? six.main : (six.subs || {})[id];
    return w2 && !/^----+$/.test(String(w2).trim()) ? String(w2) : null;
  }
  function fixSix(el){ var want = sixWant(el); if(want && (el.textContent || "").trim() !== want) el.textContent = want; }
  function watchSix(){
    if(!window.MutationObserver) return;
    if(!sixObs) sixObs = new MutationObserver(function(muts){
      for(var i=0;i<muts.length;i++){ var n = muts[i].target; if(n && n.nodeType === 3) n = n.parentNode; fixSix(n); }
    });
    var cells = document.querySelectorAll(GUARDED);
    for(var i=0;i<cells.length;i++){
      if(watchedSix.has(cells[i])) continue;
      watchedSix.add(cells[i]);
      sixObs.observe(cells[i], { childList: true, characterData: true, subtree: true });
    }
  }

  function run(){
    changed = false;
    if(snap && snap.cards) applyCards(snap.cards, snap.at);
    applyCambodia(snap);
    markAllSpecialPrizeRanks();
    maskAncientCards();
    if(liveTreeReady){
      watchSix();
      var sixCells = document.querySelectorAll(GUARDED);
      for(var si=0;si<sixCells.length;si++) fixSix(sixCells[si]);
    }
    // No event dispatch here: it made React re-render (and re-insert the stale
    // markup) in a loop. React gets its values from the server snapshot; the
    // writers above keep the DOM up to date.
  }
  function publish(j){
    if(!j) return;
    var next = {};
    Object.keys(snap || {}).forEach(function(k){ next[k] = snap[k]; });
    Object.keys(j).forEach(function(k){ next[k] = j[k]; });
    // Merge the two-draw games per draw time: a feed that carries only the
    // "set" must not drop the 6D numbers / jackpot we already have.
    if(j.hari && snap && snap.hari){
      var merged = {};
      Object.keys(j.hari).forEach(function(t){
        var cur = snap.hari[t] || {};
        var add = j.hari[t] || {};
        merged[t] = { set: add.set || cur.set, six: add.six || cur.six, jp: add.jp || cur.jp };
      });
      Object.keys(snap.hari).forEach(function(t){ if(!merged[t]) merged[t] = snap.hari[t]; });
      next.hari = merged;
    }
    snap = next;
    window.__MKT_SNAP__ = next;
    run();
    // The first real snapshot is in: the jackpot rows may be revealed.
    revealJackpot();
  }
  function pull(url, fn){ try { fetch(url, { cache: "no-store" }).then(function(r){ return r.ok ? r.json() : null; }).then(fn).catch(function(){}); } catch(e){} }

  run();
  window.addEventListener('mkt-nav-ready', function(){
    liveTreeReady = true;
    run();
  }, { once: true });
  window.setTimeout(function(){
    if(liveTreeReady) return;
    liveTreeReady = true;
    run();
  }, 2000);
  if(document.readyState === "loading"){ document.addEventListener("DOMContentLoaded", run); }
  try {
    var pending = 0;
    new MutationObserver(function(){
      if(pending) return;
      pending = setTimeout(function(){ pending = 0; run(); }, 500);
    }).observe(document.documentElement, { childList: true, characterData: true, subtree: true });
  } catch(e){}
  // Re-apply after a DOM change: React occasionally re-renders a card from its
  // built-in values, which would otherwise wipe the freshly filled numbers. The
  // observer above fires on exactly that, so the old 2.5s timer - which re-scanned
  // every card forever - is gone.
  // LiveResults already refreshes the cards every 5s; this poll only keeps the
  // boot snapshot fresh for that re-apply, so it can run far less often.
  setInterval(function(){ if(document.visibilityState === "visible") pullAll(); }, 15000);
  setInterval(markAllSpecialPrizeRanks, 1000);
  document.addEventListener("visibilitychange", function(){ if(document.visibilityState === "visible") pullAll(); });
  pullAll();
  /*
   * Jackpot amounts tick during the day, so the figure captured into the markup
   * is usually a little behind the operator's - and Sports Toto's lands a few
   * seconds after the others because its own site refuses us. Showing that old
   * number made the card read as wrong (reported 22 Oct 2026). Blank it until
   * the snapshot supplies the current one; the row stays hidden until the first
   * snapshot has been applied, with a timeout so a failed fetch cannot leave it
   * invisible for good.
   */
  function clearStaleJackpot(){
    try {
      var jpEls = document.querySelectorAll('[data-id*="jackpot"]');
      for (var ji = 0; ji < jpEls.length; ji++){
        var jt = (jpEls[ji].textContent || "").trim();
        // No regex: this script lives in a template literal, which eats the
        // backslashes (see the note above).
        if (jt.charAt(0) === "R" && jt.charAt(1) === "M") {
          jpEls[ji].setAttribute("data-jp-stale", jt);
          jpEls[ji].textContent = "----";
        }
      }
    } catch(e){}
  }
  /*
   * Show the jackpot rows once a snapshot has landed - but never put the
   * captured figure on screen again. A cell that React re-rendered back to the
   * old amount, or one the snapshot never filled, stays blank rather than
   * showing a number that is out of date.
   */
  function revealJackpot(){
    try {
      var jpEls = document.querySelectorAll('[data-id*="jackpot"]');
      for (var ji = 0; ji < jpEls.length; ji++){
        var old = jpEls[ji].getAttribute("data-jp-stale");
        var now = (jpEls[ji].textContent || "").trim();
        if (old && (now === old || now === "----")) jpEls[ji].textContent = "----";
        jpEls[ji].removeAttribute("data-jp-stale");
      }
      document.documentElement.classList.add("mkt-jp-ready");
    } catch(e){}
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", clearStaleJackpot);
  else clearStaleJackpot();
  // Fallback: if no snapshot arrives, still show the rows - blanked, never stale.
  setTimeout(revealJackpot, 6000);
  function pullAll(){ pull("/api/home-live", publish); pull("/api/cambodia-live", publish); }
  /*
   * Fail-safe for older Android WebViews and flaky mobile networks. If the
   * client sync has not cleared a pending cell shortly after the page opens,
   * reveal the server-rendered value instead of leaving the whole card blank.
   */
  window.setTimeout(function(){ document.documentElement.classList.add("mkt-live-settled"); }, 4500);
})();
`;

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  let snapObj: SnapValue = { cards: {}, perdana: {}, hari: {} };
  try {
    const snap = await getSnapshotForRender();
    snapObj = {
      // When this copy was built. The page stamps every phone-side write with
      // the moment it happens, and refuses a copy older than that write, so a
      // live number cannot be blanked back by a copy from a few seconds ago.
      at: snap.at,
      cards: snap.cards,
      perdana: snap.perdana as unknown as SnapValue["perdana"],
      hari: snap.hari as unknown as SnapValue["hari"],
      gd6: snap.gd6 as unknown as SnapValue["gd6"],
      gdjp7: snap.gdjp7,
      nine6: snap.nine6 as unknown as SnapValue["nine6"],
      nineJp: snap.nineJp,
    };
  } catch { /* ignore */ }
  const snapJson = JSON.stringify(snapObj).replace(/</g, "\\u003c");
  // Whether someone is in the installed app is now worked out by the page
  // itself: the boot script above marks <body> before the first paint and
  // AppHome keeps it in step. Reading the request user agent here was what
  // forced every page to be rendered per request, and so impossible to cache.
  return (
    <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebSite",
            name: "MKT88 4D",
            url: "https://www.mkt88.my/",
            potentialAction: {
              "@type": "SearchAction",
              target: "https://www.mkt88.my/number-history?num={search_term_string}",
              "query-input": "required name=search_term_string",
            },
          }).replace(/</g, "\\u003c") }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "MobileApplication",
            name: "MKT88 4D",
            alternateName: "MKT88 4D Live Results",
            operatingSystem: "Android 7.0+",
            applicationCategory: "UtilitiesApplication",
            description: "Live 4D results, past draws, number history and favourite-number tools for Malaysia, Singapore and Cambodia.",
            url: "https://www.mkt88.my/",
            installUrl: "https://play.google.com/store/apps/details?id=com.mkt88.app",
            downloadUrl: "https://play.google.com/store/apps/details?id=com.mkt88.app",
            image: "https://www.mkt88.my/sites/mkt88/app/mkt88-app-icon-512.png",
            offers: { "@type": "Offer", price: "0", priceCurrency: "MYR" },
            publisher: { "@type": "Organization", name: "MKT88 4D", url: "https://www.mkt88.my/" },
          }).replace(/</g, "\\u003c") }}
        />
        <script id="mkt-snapshot" type="application/json" dangerouslySetInnerHTML={{ __html: snapJson }} />
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
        {/* The App home is loaded only for the installed App and the dedicated
            /app entry. Website visitors no longer receive its markup or chunk. */}
        <AppHomeGate initialOpen />
        <div id="mkt-site">
          <LiveSnapshotProvider value={snapObj}>
            <NoticeBar />
            <TopBanner />
            {children}
          </LiveSnapshotProvider>
          <PWARegister />
          <SiteCustomizer />
          <AppTools />
        </div>
        <AppRuntimeGate />
      <LiveHighlight enabled />
    </>
  );
}
