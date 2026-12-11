import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KOTU ReturnDesk — Uniform Returns & Refunds",
  description: "Mobile-first return and refund portal for KOTU school uniforms",
};

export const viewport: Viewport = {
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
      <body className="min-h-screen bg-[#FAF8F5] text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
