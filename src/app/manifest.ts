import type { MetadataRoute } from "next";

/**
 * share_target makes "Tap" show up in Android's share sheet once installed,
 * so you can share an Instagram post, a Chrome tab or a photo straight into
 * the tray, then touch phones.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tap — share by touching phones",
    short_name: "Tap",
    description: "Share links, posts, photos, files and contacts by bringing two phones together.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0a0a0a",
    theme_color: "#0a0a0a",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // Not yet in Next's Manifest type; Chrome on Android reads it.
    ...({
      share_target: {
        action: "/share-target",
        method: "POST",
        enctype: "multipart/form-data",
        params: {
          title: "title",
          text: "text",
          url: "url",
          files: [{ name: "files", accept: ["image/*", "video/*", "audio/*", "application/pdf", "text/*", "*/*"] }],
        },
      },
    } as object),
  };
}
