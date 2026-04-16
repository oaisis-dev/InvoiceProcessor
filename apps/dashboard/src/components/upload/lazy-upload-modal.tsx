"use client";

import dynamic from "next/dynamic";

const UploadModal = dynamic(
  () => import("@/components/upload/upload-modal").then((m) => m.UploadModal),
  { ssr: false },
);

export function LazyUploadModal() {
  return <UploadModal />;
}
