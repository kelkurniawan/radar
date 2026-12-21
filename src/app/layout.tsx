import type { Metadata } from "next";
import { DM_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { SignedInProvider } from "@/components/auth/SignedInProvider";
import { PrimaryNav } from "@/components/PrimaryNav";
import { PwaProvider } from "@/components/pwa/PwaProvider";
import { ReminderCenter } from "@/components/ReminderCenter";
import { getCurrentUserFromCookies } from "@/lib/server/session";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-jakarta",
  display: "swap",
});

const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-dm-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RADAR: Peta Live dan Rute Jabodetabek",
  description:
    "Peta live Jabodetabek dengan laporan jalan warga, peringatan otomatis, estimasi armada dari jadwal GTFS, kondisi lalu lintas, 5-15 opsi rute dengan estimasi tarif, dan panduan 50 tempat wisata.",
  applicationName: "RADAR",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "RADAR",
    statusBarStyle: "default",
  },
  icons: {
    icon: [
      { url: "/icons/app-icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/app-icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon-180.png", sizes: "180x180", type: "image/png" }],
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await getCurrentUserFromCookies();

  return (
    <html lang="id">
      <body className={`${jakarta.variable} ${dmMono.variable} font-sans antialiased`}>
        <PwaProvider>
          <SignedInProvider signedIn={Boolean(user)}>
            {children}
            <ReminderCenter />
          </SignedInProvider>
          <PrimaryNav />
        </PwaProvider>
      </body>
    </html>
  );
}
