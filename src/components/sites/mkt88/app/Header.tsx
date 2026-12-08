"use client";

import Link from "next/link";
import { ASSET_BASE } from "./site-paths";
import { isCapacitorApp } from "../../../../lib/is-capacitor-app";
import { navigateInApp } from "../../../../lib/app-navigation";
import { LANG_LABEL, tr, useLang } from "../../../../lib/i18n";

const logo = ASSET_BASE + "/logo-mkt88.webp?v=4";

/**
 * The site's top menu, shown inline.
 *
 * There is no hamburger any more: these five pages are the ones people move
 * between all evening, and the three-line button hid them behind a tap. The row
 * wraps on a narrow phone instead of collapsing.
 */
const MENU = [
  { href: "/draw-schedule", key: "menuDrawSchedule" },
  { href: "/favourites", key: "menuFavourites" },
  { href: "/number-history", key: "menuHistory" },
  { href: "/dabogong", key: "menuDabogong" },
  { href: "/statistics", key: "menuHot" },
] as const;

export default function Header() {
  const [lang, setLang] = useLang();
  return (
    <header className="sticky-top navbar-inverse">
      <nav className="navbar navbar-expand-lg navbar-light p-lg-0 py-1" style={{ position: "relative", zIndex: 2 }}>
        <div className="container">
          <a
            data-mkt-home
            href="/"
            /* The logo is the link's only content and is decorative, so the
               link needs its own name - without one a screen reader announced
               "link" and nothing else (measured 14 Oct 2026). */
            aria-label={"MKT 88 4D · " + tr("home", lang)}
            style={{ textDecoration: "none" }}
            onClick={(event) => {
              if (!isCapacitorApp()) return;
              event.preventDefault();
              const target = "/app?appLaunch=" + Date.now();
              navigateInApp(target);
            }}
          >
            <div className="d-flex flex-column align-items-center mr-2">
              <img src={logo} style={{ height: 48, width: "auto" }} alt="" />
            </div>
          </a>
          <div className="navbar-collapse" id="navbarSupportedContent">
            {/* One rounded group rather than five loose links, so a wrapped row
                on a narrow screen still reads as one bar. */}
            <div
              id="menu-top-menu"
              style={{ marginLeft: "auto", maxWidth: "100%", display: "flex", flexWrap: "nowrap", overflowX: "auto", gap: 2, background: "#fff", border: "1px solid var(--j-border-soft)", borderRadius: 999, padding: 4 }}
            >
              {MENU.map((m) => (
                <Link
                  key={m.href}
                  href={m.href}
                  /* minHeight 44: these five links are the menu you use all
                     evening, and at 43px they were a pixel under the size a
                     finger is meant to hit comfortably (measured 14 Oct 2026). */
                  style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minHeight: 44, padding: "5px 10px", borderRadius: 999, fontSize: 12.5, fontWeight: 700, color: "var(--j-ink)", textDecoration: "none", whiteSpace: "nowrap", lineHeight: 1.15 }}
                >
                  {tr(m.key, lang)}
                </Link>
              ))}
              <div role="group" aria-label={tr("language", lang)} style={{ display: "inline-flex", alignItems: "center", gap: 2, paddingLeft: 4, marginLeft: 2, borderLeft: "1px solid var(--j-border-soft)" }}>
                {(["en", "ms", "zh"] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setLang(value)}
                    aria-pressed={lang === value}
                    style={{
                      minWidth: 42,
                      minHeight: 38,
                      padding: "0 7px",
                      border: 0,
                      borderRadius: 999,
                      background: lang === value ? "var(--brand)" : "transparent",
                      color: lang === value ? "#fff" : "var(--j-ink)",
                      fontSize: 11.5,
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    {LANG_LABEL[value]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </nav>
    </header>
  );
}
