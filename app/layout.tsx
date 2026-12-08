import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { ConvexClientProvider } from "@/components/providers/convex-client-provider";
import { EnsureUser } from "@/components/providers/ensure-user";
import { Toaster } from "@/components/ui/sonner";
import { Suspense } from "react";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

/**
 * Every page is rendered per request: the CSP nonce (proxy.ts) can only be applied to the inline
 * scripts of a dynamically rendered response, never to a prerendered/static shell (which would then
 * be blocked by script-src without 'unsafe-inline'). Hence Cache Components/PPR are off.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "LendLoop",
  description: "Borrow what you need. Lend what you don't.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        {/* Cache Components: auth providers read request data, so they stream inside Suspense. */}
        <Suspense fallback={null}>
          <ClerkProvider dynamic>
            <ConvexClientProvider>
              <EnsureUser />
              {children}
              <Toaster richColors closeButton />
            </ConvexClientProvider>
          </ClerkProvider>
        </Suspense>
      </body>
    </html>
  );
}
