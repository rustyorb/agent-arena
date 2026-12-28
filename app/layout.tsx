import type { Metadata } from "next";
import { Noto_Color_Emoji, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "@/lib/theme-context";
import { AppFrame } from "@/components/app-frame";

const schibsted = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font-text" });
// Older Windows has no picture for newer emoji and shows an empty box. The
// browser only downloads the slices a page uses.
const emoji = Noto_Color_Emoji({ subsets: ["emoji"], weight: "400", variable: "--font-emoji", preload: false });

export const metadata: Metadata = {
  title: "Agent Arena",
  description: "A group chat where every member is a different AI",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${schibsted.variable} ${emoji.variable}`} suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <AppFrame>{children}</AppFrame>
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
