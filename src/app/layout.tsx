import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SwRegister } from "@/components/SwRegister";
import { DEMO_MODE } from "@/lib/config";
import { INSTALL_CAPTURE_SCRIPT } from "@/lib/install";

export const metadata: Metadata = {
  title: "Tap — share anything by touching phones",
  description: "Bring two phones together and share links, posts, photos, files and contacts in a blink.",
  applicationName: "Tap",
  appleWebApp: { capable: true, title: "Tap", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#07070b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <script dangerouslySetInnerHTML={{ __html: INSTALL_CAPTURE_SCRIPT }} />
      </head>
      <body className="glow antialiased">
        {DEMO_MODE && (
          <div className="bg-amber-500/15 px-4 py-1.5 text-center text-[11px] text-amber-200">
            Demo mode: pairing works between tabs of this browser only. Add Supabase keys to pair real phones.
          </div>
        )}
        <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-[max(env(safe-area-inset-top),1rem)]">
          {children}
        </main>
        <SwRegister />
      </body>
    </html>
  );
}
