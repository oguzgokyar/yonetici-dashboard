import type { Metadata } from "next";
import "./globals.css";
import { headers } from "next/headers";
import { isAssistant } from "@/lib/asistan-host";
import { ProjectsProvider } from "@/features/projects/projects-context";

export const metadata: Metadata = {
  title: "Marka Motoru",
  description: "Markalar için içerik üretim ve dağıtım paneli",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr">
      <body>
        {isAssistant((await headers()).get("host")) ? children : <ProjectsProvider>{children}</ProjectsProvider>}
      </body>
    </html>
  );
}
