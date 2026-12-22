import { Navbar } from "@/components/Navbar";
import { AnalysisBoard } from "@/components/analysis/AnalysisBoard";

export default function HomePage() {
  return (
    <div className="min-h-screen">
      <Navbar />
      <main>
        <AnalysisBoard />
      </main>
    </div>
  );
}
