import type { Metadata, Viewport } from "next";
import { Archivo, Atkinson_Hyperlegible } from "next/font/google";
import { AuthProvider } from "@/lib/auth";
import "./globals.css";

// Atkinson Hyperlegible: designed for low-vision readers — right for waiting rooms.
const atkinson = Atkinson_Hyperlegible({ subsets: ["latin"], weight: ["400", "700"], variable: "--font-atkinson", display: "swap" });
// Archivo with its width axis: wide signboard lettering for token numbers.
const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });

export const metadata: Metadata = {
  title: { default: "TokenFlow — virtual queues on WhatsApp", template: "%s · TokenFlow" },
  description: "Customers scan a QR code, join the queue on WhatsApp, and get called when it's their turn. For clinics, banks, salons, restaurants and hotels.",
};

export const viewport: Viewport = {
  themeColor: "#14213d",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${atkinson.variable} ${archivo.variable}`}>
      <body className="min-h-dvh font-sans">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
