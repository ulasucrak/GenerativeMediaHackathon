import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./match.css";
import "./mobile.css";
import "./edu.css";

export const metadata: Metadata = {
  title: "Çizgi Düellosu",
  description: "AI çiziyor, sen tahmin et. fal ile adım adım çizilen kelimeleri rakibinden önce bil.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", interactiveWidget: "resizes-visual" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Atkinson+Hyperlegible+Next:wght@400;700&display=swap"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
