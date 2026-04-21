import { Suspense } from "react";
import { getExcelFilesData } from "@/lib/queries/excel-files";
import { ExcelFilesClient } from "./excel-files-client";
import { ExcelFilesHeader } from "./excel-files-header";

async function ExcelFilesContent() {
  const data = await getExcelFilesData();
  return <ExcelFilesClient exports={data.entries} invoiceMap={data.invoiceMap} />;
}

export default function ExcelFilesPage() {
  return (
    <div className="flex flex-col gap-6">
      <ExcelFilesHeader />
      <Suspense fallback={null}>
        <ExcelFilesContent />
      </Suspense>
    </div>
  );
}
