import type { MetadataRoute } from "next";

const ASSET = "/sites/mkt88/app";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MKT88 4D Live Results",
    short_name: "MKT88",
    description: "Live 4D results, past draws and number history for Malaysia, Singapore and Cambodia.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f7f7f7",
    theme_color: "#1633c7",
    lang: "en",
    icons: [
      { src: ASSET + "/mkt88-app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: ASSET + "/mkt88-app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
