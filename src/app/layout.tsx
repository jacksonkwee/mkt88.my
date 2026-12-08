import type { Metadata, Viewport } from "next";
import "./vendor/bootstrap.min.css";
import "./vendor/font-awesome-subset.css";
import "./vendor/theme-style.css";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL("https://www.mkt88.my"),
  applicationName: "MKT88 4D",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/sites/mkt88/app/favicon.ico", sizes: "any" },
      { url: "/sites/mkt88/app/mkt88-app-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/sites/mkt88/app/mkt88-app-icon-512.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  themeColor: "#1633c7",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        suppressHydrationWarning
        className="home wp-singular page-template-default page page-id-3 wp-theme-oldtheme-lottery-frontend d-flex flex-column aa-prefix-live4-"
      >
        {children}
      </body>
    </html>
  );
}
