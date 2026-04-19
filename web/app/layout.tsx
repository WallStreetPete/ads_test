import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ai-ad-studio",
  description: "Voice + text → hyper-real, character-consistent video ads.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
