import type { Metadata } from "next";
import { DM_Mono, Hanken_Grotesk } from "next/font/google";
import Boot from "@/components/shell/Boot";
import "@/styles/globals.css";

const ui = Hanken_Grotesk({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-ui" });
const mono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: { default: "Inbetween", template: "%s · Inbetween" },
  description: "Paste a script, get an animated film.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${ui.variable} ${mono.variable}`}>
      <body>
        <Boot />
        {children}
      </body>
    </html>
  );
}
