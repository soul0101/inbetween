"use client";

import { useRef, useState } from "react";
import { useStudio } from "@/studio/store";
import s from "./cast.module.css";

/** Describe, upload SVG, upload Lottie. Used by the sidebar row and the board's add tile. */
export function useAddCast() {
  const addDescribed = useStudio((x) => x.addDescribed);
  const importFile = useStudio((x) => x.importFile);
  const [error, setError] = useState<string | null>(null);
  const svgRef = useRef<HTMLInputElement>(null);
  const lottieRef = useRef<HTMLInputElement>(null);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      await importFile(f);
    } catch (e) {
      setError(e instanceof Error ? e.message : "This file could not be read");
    }
  };

  const inputs = (
    <>
      <input
        ref={svgRef}
        type="file"
        accept=".svg,image/svg+xml"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={lottieRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </>
  );
  return {
    error,
    setError,
    inputs,
    pickSvg: () => svgRef.current?.click(),
    pickLottie: () => lottieRef.current?.click(),
    describe: (text: string) => addDescribed(text),
  };
}

export function DescribeInput({ onDone, onSubmit }: { onDone: () => void; onSubmit: (v: string) => void }) {
  const [v, setV] = useState("");
  return (
    <input
      className={s.describe}
      autoFocus
      aria-label="Describe a character or prop"
      placeholder="A barista with a green apron"
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => !v.trim() && onDone()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onDone();
        if (e.key === "Enter" && v.trim()) {
          onSubmit(v.trim());
          setV("");
          onDone();
        }
      }}
    />
  );
}
