import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { LiquidLayer } from "@/components/LiquidLayer";
import { SwRegister } from "@/components/SwRegister";
import { DEMO_MODE } from "@/lib/config";
import { INSTALL_CAPTURE_SCRIPT } from "@/lib/install";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });
const instrument = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["italic"], variable: "--font-instrument", display: "swap" });

export const metadata: Metadata = {
  title: "Tap — share anything by touching phones",
  description: "Bring two phones together and share links, posts, photos, files and contacts in a blink.",
  applicationName: "Tap",
  appleWebApp: { capable: true, title: "Tap", statusBarStyle: "black-translucent" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} ${instrument.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INSTALL_CAPTURE_SCRIPT }} />
      </head>
      <body className="grain font-sans antialiased">
        {DEMO_MODE && (
          <div className="label border-b border-line px-4 py-2 text-center !normal-case !tracking-normal">
            Demo mode · pairing works between tabs of this browser only
          </div>
        )}
        <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-[max(env(safe-area-inset-top),0.75rem)]">
          {children}
        </main>
        <LiquidLayer />
        <SwRegister />
      </body>
    </html>
  );
}
