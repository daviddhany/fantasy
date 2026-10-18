"use client";


import { useT } from "@/lib/i18n/client";
import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Accessible modal on the native <dialog> element (focus trap, Esc to close, inert background). */
export function Modal({ open, onClose, title, children, className }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; className?: string }) {
  const t = useT();
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      aria-label={title}
      className={cn("m-auto w-[min(94vw,32rem)] rounded-3xl border border-white/15 bg-navy-800 p-0 text-ink shadow-card backdrop:bg-black/70", className)}
    >
      {open && (
        <div className="max-h-[88dvh] overflow-y-auto p-5" dir="rtl">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-xl font-extrabold">{title}</h2>
            <button type="button" onClick={onClose} aria-label={t("إغلاق")} className="grid size-11 place-items-center rounded-full bg-white/10">
              <X className="size-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
