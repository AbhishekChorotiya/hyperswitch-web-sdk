import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "OpenPurchase Next.js example" };

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: "2rem auto", maxWidth: 480 }}>
        {children}
      </body>
    </html>
  );
}
