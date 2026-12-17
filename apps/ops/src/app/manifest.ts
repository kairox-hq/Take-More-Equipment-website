import type { MetadataRoute } from "next";

/**
 * Installed OPS opens in its own window. Stock, orders and other staff
 * records need a connection, so the app does not keep an offline cache.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Take More OPS",
    short_name: "OPS",
    description: "Stock intake, workshop, sales and publishing for Take More Equipment.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#080805",
    theme_color: "#080805",
    icons: [
      { src: "/pwa-192.png", sizes: "192x192", type: "image/png" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png" },
      { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
