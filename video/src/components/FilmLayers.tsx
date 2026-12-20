import React from "react";
import { C, FONT } from "../theme";
import { Character, NEIGHBOUR_A, NEIGHBOUR_B, ROSA } from "./Character";

/** One frame of Rosa's film, built as the app builds it: eight planes, back to front. 1280x720. */
export const W = 1280, H = 720;
const O = C.outline;

export type PlaneId = "Sky" | "City" | "Wall" | "Floor" | "Cast" | "Foreground" | "Light" | "Captions";
export const PLANES: PlaneId[] = ["Sky", "City", "Wall", "Floor", "Cast", "Foreground", "Light", "Captions"];

const Svg: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: "absolute", inset: 0, overflow: "visible" }}>{children}</svg>
);

export const Plane: React.FC<{ id: PlaneId; t: number; wall?: string }> = ({ id, t, wall = "#8FA693" }) => {
  switch (id) {
    case "Sky":
      return (
        <Svg>
          <rect width={W} height={H} fill="#CFE0EC" />
          <g fill="#FFFDF8" stroke={O} strokeWidth={3}>
            <path d={`M${880 + (t % 400) * 0.1},150 q20,-40 60,-20 q30,-30 60,0 q40,0 30,30 h-150 q-20,-10 0,-10 z`} />
          </g>
        </Svg>
      );
    case "City":
      return (
        <Svg>
          {[[830, 210, 70], [900, 170, 60], [960, 230, 80], [1040, 190, 60], [1095, 250, 50]].map(([x, y, w], i) => (
            <rect key={i} x={x} y={y} width={w} height={420 - y} fill={i % 2 ? "#9FB3C4" : "#B4C4D2"} stroke={O} strokeWidth={3} />
          ))}
        </Svg>
      );
    case "Wall":
      return (
        <Svg>
          <path d={`M0,0 H${W} V560 H0 Z M840,110 V390 H1110 V110 Z`} fill={wall} fillRule="evenodd" stroke={O} strokeWidth={3} />
          <rect x={0} y={440} width={W} height={120} fill="rgba(28,27,25,0.12)" stroke={O} strokeWidth={3} />
          <g fill="none" stroke={O} strokeWidth={4}>
            <rect x={840} y={110} width={270} height={280} />
            <path d="M975,110 V390 M840,250 H1110" />
          </g>
          <rect x={828} y={386} width={294} height={16} rx={4} fill="#E8DCC4" stroke={O} strokeWidth={3} />
          {/* bread shelf */}
          <g stroke={O} strokeWidth={3}>
            <rect x={130} y={150} width={330} height={14} rx={4} fill="#9A6B4B" />
            <rect x={130} y={250} width={330} height={14} rx={4} fill="#9A6B4B" />
            {[0, 1, 2, 3].map((i) => <ellipse key={i} cx={175 + i * 80} cy={134} rx={32} ry={18} fill="#D9A15E" />)}
            {[0, 1, 2].map((i) => <ellipse key={i} cx={200 + i * 95} cy={234} rx={36} ry={18} fill="#C98B4E" />)}
          </g>
          <g stroke={O} strokeWidth={3}>
            <path d="M600,0 V70" fill="none" />
            <path d="M560,110 L640,110 L620,70 L580,70 Z" fill="#F0DC98" />
          </g>
        </Svg>
      );
    case "Floor":
      return (
        <Svg>
          <rect x={0} y={540} width={W} height={180} fill="#8B6A54" stroke={O} strokeWidth={3} />
          {[0, 1, 2].map((i) => <path key={i} d={`M0,${582 + i * 46} H${W}`} stroke="rgba(28,27,25,0.25)" strokeWidth={3} />)}
        </Svg>
      );
    case "Cast": {
      const wave = Math.sin(t / 5) * 14;
      return (
        <div style={{ position: "absolute", inset: 0 }}>
          <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
            <g stroke={O} strokeWidth={3}>
              <rect x={700} y={420} width={150} height={170} rx={10} fill="#D9D4CC" />
              <rect x={722} y={476} width={106} height={80} rx={6} fill="#3E3A40" />
              <rect x={716} y={438} width={118} height={20} rx={4} fill="#B8B1A6" />
            </g>
            {[0, 1, 2].map((i) => <ellipse key={i} cx={[400, 560, 960][i]} cy={612} rx={70} ry={10} fill="rgba(28,27,25,0.18)" />)}
          </svg>
          <div style={{ position: "absolute", left: 330, top: 228 }}>
            <Character look={ROSA} size={392} pose={{ armR: 150 + wave, armL: 10, mouth: "open", blink: t % 80 < 4 ? 1 : 0 }} />
          </div>
          <div style={{ position: "absolute", left: 490, top: 236 }}>
            <Character look={NEIGHBOUR_B} size={384} pose={{ armR: 30, armL: 20, mouth: "smile", look: -0.6 }} />
          </div>
          <div style={{ position: "absolute", left: 892, top: 222 }}>
            <Character look={NEIGHBOUR_A} size={398} pose={{ armR: 140 - wave, armL: 12, mouth: "open", look: -1 }} />
          </div>
        </div>
      );
    }
    case "Foreground":
      return (
        <Svg>
          <g stroke={O} strokeWidth={3} fill="#6E9A62">
            <path d="M-20,720 Q40,520 150,470 Q120,600 60,720 Z" />
            <path d="M20,720 Q140,560 250,560 Q180,650 120,720 Z" fill="#5E8A55" />
            <path d="M-40,640 Q-10,520 60,480 Q60,580 20,660 Z" fill="#7FAA72" />
          </g>
          <rect x={1080} y={600} width={260} height={140} rx={8} fill="#B88A63" stroke={O} strokeWidth={3} />
        </Svg>
      );
    case "Light":
      return (
        <Svg>
          <path d="M840,110 L1110,110 L760,720 L260,720 Z" fill="rgba(255,236,190,0.28)" />
        </Svg>
      );
    case "Captions":
      return (
        <div style={{ position: "absolute", left: 0, right: 0, top: 600, display: "flex", justifyContent: "center", gap: 18 }}>
          <span style={{ fontFamily: FONT, fontWeight: 700, fontSize: 56, color: "#FFFDF8", WebkitTextStroke: `10px ${O}`, paintOrder: "stroke fill", letterSpacing: "0.02em" }}>
            WARM
          </span>
          <span style={{ fontFamily: FONT, fontWeight: 700, fontSize: 56, color: O, background: C.caption, padding: "0 14px", borderRadius: 10, border: `4px solid ${O}`, letterSpacing: "0.02em" }}>
            AGAIN.
          </span>
        </div>
      );
  }
};
