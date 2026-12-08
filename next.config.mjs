/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  output: undefined,
  async redirects() {
    return [
      { source: "/4d-results", destination: "/4dresults", permanent: true },
      { source: "/4d-results/", destination: "/4dresults", permanent: true },
    ];
  },
  async headers() {
    return [
      // Android app downloads: force the browser to download the APK and treat
      // it as an Android package instead of rendering it as a text/binary file.
      {
        source: "/mkt88-4d-v1.7.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v1.7.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v1.8.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v1.8.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v1.9.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v1.9.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.1.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.1.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.2.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.2.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.3.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.3.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.4.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.4.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.7.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.7.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.8.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.8.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.9.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.9.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.10.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.10.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.11.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.11.apk"' },
        ],
      },
      {
        source: "/mkt88-4d-v2.19.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.19.apk"' },
        ],
      },
      {
        // v2.21 is kept for older download links.
        source: "/mkt88-4d-v2.21.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.21.apk"' },
        ],
      },
      {
        // Current build: carries exact-alarm support for lucky reminders.
        source: "/mkt88-4d-v2.26.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.26.apk"' },
        ],
      },
      {
        // Current build: starts the WebView from a clean, cache-busted home page.
        source: "/mkt88-4d-v2.27.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.27.apk"' },
        ],
      },
      {
        // Current build: keeps every mkt88.my navigation inside the App WebView.
        source: "/mkt88-4d-v2.28.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.28.apk"' },
        ],
      },
      {
        // Current build: boot-time logo recovery and automatic WebView recovery.
        source: "/mkt88-4d-v2.29.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.29.apk"' },
        ],
      },
      {
        // Current build: clears stale first-open WebView/Service Worker data.
        source: "/mkt88-4d-v2.30.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.30.apk"' },
        ],
      },
      {
        // Current build: game logos force-refresh through the native WebView.
        source: "/mkt88-4d-v2.31.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.31.apk"' },
        ],
      },
      {
        // Current build: MKT logo returns home; game logos force-refresh.
        source: "/mkt88-4d-v2.32.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="mkt88-4d-v2.32.apk"' },
        ],
      },
      // Pages (and the phone app's WebView) must always revalidate, otherwise a
      // cached page shell can show an older draw for a long time.
      {
        source: "/:path*",
        headers: [
          { key: "Cache-Control", value: "no-cache, must-revalidate" },
          { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline' https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://adservice.google.com https://tpc.googlesyndication.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net wss://socket.4dking.live:8442; frame-src https://googleads.g.doubleclick.net https://tpc.googlesyndication.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      {
        source: "/",
        headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }],
      },
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
      },
      // Local logo / picture assets.
      {
        source: "/sites/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=604800" }],
      },
    ];
  },
};
export default nextConfig;
