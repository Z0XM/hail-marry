import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Hail Marry",
    short_name: "Hail Marry",
    description: "Plan, run and live-track our road trip.",
    start_url: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0b0a09",
    theme_color: "#0b0a09",
    icons: [
      { src: "/pwa-icon/192", sizes: "192x192", type: "image/png" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png" },
      { src: "/pwa-icon/512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
