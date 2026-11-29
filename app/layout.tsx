import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SPARTAN Trading OS | Trading Intelligence",
  description: "Precision in Every Move. A structured XAUUSD market-analysis workspace.",
  applicationName: "SPARTAN Trading OS",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "SPARTAN" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#10141d",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
