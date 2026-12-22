import { setRequestLocale } from "next-intl/server";
import { Navbar } from "@/components/Navbar";
import { AnalysisBoard } from "@/components/analysis/AnalysisBoard";

export default async function HomePage({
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
        <AnalysisBoard />
      </main>
    </div>
  );
}
