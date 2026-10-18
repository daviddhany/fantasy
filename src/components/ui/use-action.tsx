"use client";

import { useRouter } from "next/navigation";
import * as React from "react";
import type { ActionResult } from "@/lib/actions-util";
import { Button, type ButtonProps } from "./button";

/** Runs a server action, shows its error, refreshes server data on success. */
export function useAction() {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const [error, setError] = React.useState<string | null>(null);
  const run = React.useCallback(
    <T,>(fn: () => Promise<ActionResult<T>>, onOk?: (d: T) => void) => {
      setError(null);
      start(async () => {
        const r = await fn();
        if (!r.ok) setError(r.error);
        else {
          onOk?.(r.data);
          router.refresh();
        }
      });
    },
    [router],
  );
  return { run, pending, error, setError };
}

export function ActionButton<T>({ action, onDone, confirmText, children, ...props }: Omit<ButtonProps, "onClick"> & { action: () => Promise<ActionResult<T>>; onDone?: (d: T) => void; confirmText?: string }) {
  const { run, pending, error } = useAction();
  return (
    <span className="inline-flex flex-col gap-1">
      <Button
        {...props}
        disabled={pending || props.disabled}
        onClick={() => {
          if (confirmText && !window.confirm(confirmText)) return;
          run(action, onDone);
        }}
      >
        {pending ? "..." : children}
      </Button>
      {error && (
        <span role="alert" className="text-sm font-bold text-danger">
          {error}
        </span>
      )}
    </span>
  );
}

export function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="rounded-2xl bg-red-500/15 px-4 py-3 text-sm font-bold text-danger">
      {error}
    </p>
  ) : null;
}
