import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { Providers } from "@/components/shared/Providers";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#060b14",
};

export const metadata: Metadata = {
  title: "Minnie // Realtime AI Assistant",
  description:
    "Minnie real-time AI assistance platform with 3D companion, voice control, streaming chat, and Windows/iOS/Android/IoT automation.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Minnie",
  },
  keywords: [
    "Minnie",
    "AI assistant",
    "Gemini",
    "Next.js",
    "TypeScript",
    "Tailwind CSS",
    "real-time",
    "voice control",
    "3D",
  ],
  authors: [{ name: "Minnie Project" }],
  icons: {
    icon: "/minnie-avatar.jpg",
    apple: "/minnie-avatar.jpg",
  },
  openGraph: {
    title: "Minnie // Realtime AI Assistant",
    description: "Minnie 3D voice companion with real-time Gemini AI and system control",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning className="dark">
      <head>
        {/* Default to dark theme before hydration to avoid the light-mode flash */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var s=localStorage.getItem('theme');if(s==='light'){document.documentElement.classList.remove('dark')}}catch(e){}`,
          }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        <Providers>
          {children}
          <Toaster />
        </Providers>
      </body>
    </html>
  );
}
