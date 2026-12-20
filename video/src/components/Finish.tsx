import React from "react";
import { AbsoluteFill } from "remotion";
import { Grain } from "./Grain";

/** Wraps a part with the paper-grain finish so each part previews as it appears in Main. */
export function withFinish<P extends object>(Comp: React.FC<P>): React.FC<P> {
  const Wrapped: React.FC<P> = (p) => (
    <AbsoluteFill>
      <Comp {...p} />
      <Grain />
    </AbsoluteFill>
  );
  return Wrapped;
}
