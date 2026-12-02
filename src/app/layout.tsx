import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/ui/Toast";
import ServiceWorkerRegister from "@/components/pwa/ServiceWorkerRegister";

export const metadata: Metadata = {
  title: "Airship Express — Operations & Shipment Execution",
  description:
    "Parcel management platform: booking, live tracking, seller tools and customer notifications.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Airship" },
  icons: {
    icon: [
      { url: "/icons/icon.svg?v=2", type: "image/svg+xml" },
      { url: "/icons/airship-icon.png?v=2", type: "image/png", sizes: "512x512" },
      { url: "/icons/airship-pink-mark.png?v=2", type: "image/png" },
    ],
    apple: "/icons/airship-icon.png?v=2",
  },
};

export const viewport: Viewport = {
  themeColor: "#ec4899",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  // suppressHydrationWarning on <html>: the inline theme script above
  // intentionally adds the `dark` class before hydration (stored choice or OS
  // preference) so there is no theme flash. React must not manage that class —
  // without this flag every dark-mode visitor gets a hydration mismatch on
  // the <html> element on every page.
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){
  try {
    var t = localStorage.getItem("theme");
    var dark = t ? t === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
    if (dark) document.documentElement.classList.add("dark");
  } catch (e) {}
})();`,
          }}
        />
      </head>
      <body className="font-sans text-slate-800 dark:text-slate-200 dark:bg-slate-950">
        <ToastProvider>{children}</ToastProvider>
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
