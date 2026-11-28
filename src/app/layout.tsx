import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Çöp Adam Düellosu",
  description: "fal ile adım adım çizilen kelimeleri rakibinden önce tahmin et.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body>
        <main className="container">{children}</main>
      </body>
    </html>
  );
}
