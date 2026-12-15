"use client";

/* "Drop files or click to upload": the dashed box beside a form. It only
 * hands over the files; the form uploads and keeps them. */

import { useRef, type DragEvent } from "react";
import { FiUploadCloud } from "react-icons/fi";

import { ATTACHMENT_ACCEPT } from "./attachments.api";

export default function Dropzone({ uploading, onFiles }: { uploading: number; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);

  const take = (files: FileList | null) => {
    const chosen = Array.from(files || []);
    if (chosen.length) onFiles(chosen);
    // The same file can be chosen again after it is removed.
    if (input.current) input.current.value = "";
  };

  const drop = (event: DragEvent) => {
    event.preventDefault();
    take(event.dataTransfer.files);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={drop}
        className="flex w-full flex-col items-center gap-1.5 rounded-lg border border-dashed border-[#c8c8c8] px-3 py-6 text-center text-[#777777] hover:border-[#233353] dark:border-[#17304a] dark:text-slate-400"
      >
        <FiUploadCloud size={18} />
        <span className="text-[12px]">{uploading ? `Uploading ${uploading}...` : "Drop files or click to upload"}</span>
        <span className="text-[10px]">PDF, DOC, XLS up to 10MB</span>
      </button>
      <input ref={input} type="file" multiple accept={ATTACHMENT_ACCEPT} className="hidden" onChange={(event) => take(event.target.files)} />
    </>
  );
}
