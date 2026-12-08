import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "MKT88 4D App",
  robots: { index: false, follow: false },
};

/**
 * Dedicated WebView entry. The installed App sees its own home screen through
 * AppHomeGate; a browser opening this URL gets a small download fallback.
 */
export default function AppEntryPage() {
  return (
    <main className="container py-5 mkt-app-web-fallback">
      <h1 className="h3">MKT88 4D App</h1>
      <p>Open MKT88 in the installed Android App, or install it from Google Play.</p>
      <a className="btn btn-danger" href="https://play.google.com/store/apps/details?id=com.mkt88.app">
        Download MKT88 App
      </a>
    </main>
  );
}
