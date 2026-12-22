import { setRequestLocale } from "next-intl/server";
import { Navbar } from "@/components/Navbar";
import { PlayVsComputer } from "@/components/play/PlayVsComputer";

export default async function PlayPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <div className="min-h-screen">
      <Navbar />
      <main>
        <PlayVsComputer />
      </main>
    </div>
  );
}
