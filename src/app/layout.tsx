import type { Metadata } from "next";
import { DM_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { SignedInProvider } from "@/components/auth/SignedInProvider";
import { PrimaryNav } from "@/components/PrimaryNav";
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
  title: "RuteKita — Peta Live & Rencana Rute Jabodetabek",
  description:
    "Peta live Jabodetabek dengan laporan jalan, kondisi lalu lintas, rute KRL/MRT/LRT/TransJakarta, progres kendaraan, serta 5–15 opsi rute dan akomodasi dengan estimasi tarif.",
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
        <SignedInProvider signedIn={Boolean(user)}>
          {children}
          <ReminderCenter />
        </SignedInProvider>
        <PrimaryNav />
      </body>
    </html>
  );
}
