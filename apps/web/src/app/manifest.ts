import type { MetadataRoute } from "next";

// Lets customers "Add to Home Screen" — required for web push on iPhone.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Qwik",
    short_name: "Qwik",
    description: "Your turn, right on time.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f9f8",
    theme_color: "#047857",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
    ],
  };
}
