import type { Metadata, Viewport } from "next";
import { AppUpdateBanner } from "@/components/offline/update-banner";
import "./globals.css";

export const metadata: Metadata = {
  title: "Apex Codester",
  description:
    "Multi-company distribution, accounts & inventory system for Pakistan market",
  applicationName: "Apex Codester",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icons/icon-192.png", type: "image/png", sizes: "192x192" }],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192" }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Apex",
  },
};

export const viewport: Viewport = {
  themeColor: "#d65a42",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/icons/icon-192.png" type="image/png" sizes="192x192" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      </head>
      <body
        className="antialiased"
        suppressHydrationWarning
      >
        <AppUpdateBanner />
        {children}
      </body>
    </html>
  );
}
