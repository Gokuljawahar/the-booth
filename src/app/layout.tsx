import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "The Booth: live Solana market broadcast",
  description:
    "An AI agent that watches Solana markets with CoinGecko data and broadcasts the stories that matter. Every number is traceable to its source.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
