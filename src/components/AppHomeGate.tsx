"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { isCapacitorApp } from "../lib/is-capacitor-app";

const AppHome = dynamic(() => import("./AppHome"), {
  ssr: false,
  loading: () => null,
});

function appHomePath(): boolean {
  try {
    const path = window.location.pathname;
    return path === "/" || path === "" || path === "/app";
  } catch {
    return false;
  }
}

/**
 * Keep the large App-only screen out of public website bundles.
 *
 * The server renders a tiny branded splash outside #mkt-site. The AppHome chunk
 * is imported only after the WebView identifies itself and lands on /app (or the
 * legacy root URL still used by installed builds).
 */
export default function AppHomeGate({ initialOpen = false, entry = false }: { initialOpen?: boolean; entry?: boolean }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const appHome = isCapacitorApp() && appHomePath();
    setShow(appHome);
    document.body.classList.toggle("mkt-app-browser", entry && !appHome);
    if (!appHome) document.body.classList.remove("mkt-app-ready");
  }, [entry]);

  useEffect(() => {
    if (show) document.body.classList.add("mkt-app-ready");
    return () => document.body.classList.remove("mkt-app-ready");
  }, [show]);

  return (
    <>
      <div className={`mkt-app-splash${entry ? " mkt-app-splash-entry" : ""}`} aria-hidden={show}>
        <img src="/sites/mkt88/app/logo-mkt88.webp?v=4" alt="" />
      </div>
      {show ? <AppHome initialOpen={initialOpen} /> : null}
    </>
  );
}
