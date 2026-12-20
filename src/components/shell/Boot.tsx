"use client";

import { useEffect } from "react";
import { bootStudio } from "@/studio/store";

let booted = false;

/** Restores the saved project once on the client and applies `?demo=`. */
export default function Boot() {
  useEffect(() => {
    if (booted) return;
    booted = true;
    void bootStudio();
  }, []);
  return null;
}
