import React from "react";
import { Composition } from "remotion";
import { FPS } from "./lib/anim";
import { f, PARTS, TOTAL_FRAMES } from "./timing";
import { Main, Show, SHOW_FILES, ShowFile } from "./Main";
import { Part1Pain } from "./parts/Part1Pain";
import { Part2Nexus, Part2Product } from "./parts/Part2Nexus";
import { Part2Build } from "./parts/Part2Build";
import { Part3Walkthrough } from "./parts/Part3Walkthrough";
import { Part4Feature } from "./parts/Part4Feature";
import { withFinish } from "./components/Finish";

const common = { fps: FPS, width: 1920, height: 1080 } as const;
const props = { subtitles: true };
const mainProps = { subtitles: true, standIn: false };

export const Root: React.FC = () => (
  <>
    <Composition id="Main" component={Main} durationInFrames={TOTAL_FRAMES} defaultProps={mainProps} {...common} />
    {(Object.keys(SHOW_FILES) as ShowFile[]).map((file) => (
      <Composition
        key={file}
        id={`Show-${file}`}
        component={Show}
        durationInFrames={f(SHOW_FILES[file].to) - f(SHOW_FILES[file].from)}
        defaultProps={{ file }}
        {...common}
      />
    ))}
    <Composition id="Part1Pain" component={withFinish(Part1Pain)} durationInFrames={f(PARTS.pain.dur)} defaultProps={props} {...common} />
    <Composition id="Part2Product" component={withFinish(Part2Product)} durationInFrames={f(PARTS.product.dur)} defaultProps={props} {...common} />
    <Composition id="Part2Build" component={withFinish(Part2Build)} durationInFrames={f(PARTS.build.dur)} defaultProps={props} {...common} />
    <Composition id="Part2Nexus" component={withFinish(Part2Nexus)} durationInFrames={f(PARTS.nexus.dur)} defaultProps={props} {...common} />
    <Composition id="Part3Walkthrough" component={withFinish(Part3Walkthrough)} durationInFrames={f(PARTS.walkthrough.dur)} defaultProps={props} {...common} />
    <Composition id="Part4Feature" component={withFinish(Part4Feature)} durationInFrames={f(PARTS.feature.dur)} defaultProps={props} {...common} />
  </>
);
