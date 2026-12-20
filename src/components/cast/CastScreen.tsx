"use client";

import Link from "next/link";
import { ui } from "@/components/ui";
import { useStudio } from "@/studio/store";
import Board from "./Board";
import s from "./cast.module.css";

/** Every cast item on one board; each opens its own page. */
export default function CastScreen() {
  const hydrated = useStudio((x) => x.hydrated);
  const cast = useStudio((x) => x.project.cast);
  const busy = useStudio((x) => !!x.running.breakdown);
  if (!hydrated) return null;
  if (!cast.length && !busy) {
    return (
      <div className={s.center}>
        No cast yet
        <Link href="/script" className={ui.ghost}>
          Go to Script
        </Link>
      </div>
    );
  }
  return <Board />;
}
