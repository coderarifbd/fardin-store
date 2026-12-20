import type { Metadata } from "next";
import { Geist_Mono, Hind_Siliguri } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const hindSiliguri = Hind_Siliguri({
  variable: "--font-hind-siliguri",
  subsets: ["bengali", "latin"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ফারদিন স্টোর",
  description: "ফারদিন স্টোর — ইলেকট্রনিক্স ও ইলেকট্রিক্যাল শপ ম্যানেজমেন্ট",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="bn"
      className={`${hindSiliguri.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans">
        {children}
        <Toaster richColors position="top-right" />
      </body>
    </html>
  );
}
