import { SectionReveal } from "@/components/ui/section-reveal";
import { UploadSection } from "./upload-section";

export default function UploadPage() {
  return (
    <div className="flex flex-col gap-8">
      <SectionReveal>
        <UploadSection />
      </SectionReveal>
    </div>
  );
}
