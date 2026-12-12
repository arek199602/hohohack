import type { Metadata, Viewport } from "next";
import "@/styles/e2e.css";

import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Mushroom & Co. support",
  description: "The support chat of Mushroom & Co., a fictional shop of mushroom grow kits.",
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }] },
};

export const viewport: Viewport = {
  themeColor: "#000000",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      {/* h-dvh, not min-h-dvh: the conversation scrolls inside the page so the message box stays in view. */}
      <body className="flex h-dvh flex-col">
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
