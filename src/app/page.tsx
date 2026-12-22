import { redirect } from "next/navigation";

import { headers } from "next/headers";
import { isAssistant } from "@/lib/asistan-host";
import { Portal } from "@/features/asistan/portal";

export default async function Home() {
  if (isAssistant((await headers()).get("host"))) return <Portal />;
  redirect("/projects");
}
