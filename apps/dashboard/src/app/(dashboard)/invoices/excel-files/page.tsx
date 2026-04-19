"use client";

import { ExcelFilesLoader } from "./excel-files-loader";

export default function ExcelFilesPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          Excel Files
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Browse and manage your exported invoice spreadsheets
        </p>
      </div>

      <ExcelFilesLoader />
    </div>
  );
}
