import React from "react";
import { C } from "../theme";

export type Look = {
  skin: string;
  hair: string;
  hairStyle: "bun" | "short" | "curly" | "long" | "cap";
  top: string;
  apron?: string;
  pants: string;
  shoes?: string;
  glasses?: boolean;
  beard?: boolean;
};

export type Pose = {
  armL?: number; // degrees, positive raises outward
  armR?: number;
  mouth?: "smile" | "open" | "flat" | "worried";
  brows?: number; // -1 worried .. 1 raised
  blink?: number; // 0 open .. 1 closed
  look?: number; // pupil x offset -1..1
};

const O = C.outline;
const SW = 3.5;

/** Front-facing cutout character in the films' style. viewBox 200x420. */
export const Character: React.FC<{ look: Look; pose?: Pose; size?: number; style?: React.CSSProperties; flat?: boolean }> = ({
  look, pose = {}, size = 420, style, flat,
}) => {
  const { armL = 6, armR = 6, mouth = "smile", brows = 0, blink = 0, look: lx = 0 } = pose;
  const shoe = look.shoes ?? "#3B2F2A";
  const eyeRy = 12 * (1 - blink * 0.92);
  const pupil = (cx: number) => (
    <>
      <ellipse cx={cx} cy={100} rx={11} ry={eyeRy} fill="#FFFDF8" stroke={O} strokeWidth={2.5} />
      {blink < 0.6 ? (
        <>
          <circle cx={cx + lx * 3} cy={101} r={6.2} fill={O} />
          <circle cx={cx + lx * 3 + 2} cy={98.5} r={1.8} fill="#FFFDF8" />
        </>
      ) : null}
    </>
  );
  const browY = 80 - brows * 4;
  const browTilt = brows < 0 ? -brows * 6 : 0;
  const arm = (side: -1 | 1, angle: number) => {
    const sx = side === -1 ? 62 : 138;
    const rot = side === -1 ? angle : -angle;
    return (
      <g transform={`rotate(${rot} ${sx} 160)`}>
        <rect x={sx - 10} y={156} width={20} height={98} rx={10} fill={look.top} stroke={O} strokeWidth={SW} />
        <circle cx={sx} cy={262} r={11} fill={look.skin} stroke={O} strokeWidth={SW} />
      </g>
    );
  };
  const hairBack = () => {
    if (look.hairStyle === "bun") return <circle cx={100} cy={34} r={20} fill={look.hair} stroke={O} strokeWidth={SW} />;
    if (look.hairStyle === "long") return <rect x={44} y={70} width={112} height={104} rx={30} fill={look.hair} stroke={O} strokeWidth={SW} />;
    if (look.hairStyle === "curly")
      return (
        <g fill={look.hair} stroke={O} strokeWidth={SW}>
          {[...Array(11)].map((_, i) => {
            const a = Math.PI * (0.95 + (i / 10) * 1.1);
            return <circle key={i} cx={100 + Math.cos(a) * 52} cy={92 + Math.sin(a) * 52} r={17} />;
          })}
        </g>
      );
    return null;
  };
  const hairFront = () => {
    if (look.hairStyle === "cap")
      return (
        <g>
          <path d="M46,86 Q46,36 100,36 Q154,36 154,86 Z" fill={look.hair} stroke={O} strokeWidth={SW} strokeLinejoin="round" />
          <rect x={40} y={78} width={120} height={14} rx={7} fill={look.hair} stroke={O} strokeWidth={SW} />
        </g>
      );
    if (look.hairStyle === "curly")
      return <path d="M52,92 Q50,44 100,42 Q150,44 148,92 Q138,66 116,64 Q100,74 84,64 Q62,66 52,92 Z" fill={look.hair} stroke={O} strokeWidth={SW} strokeLinejoin="round" />;
    if (look.hairStyle === "short")
      return <path d="M50,94 Q46,40 100,40 Q154,40 150,94 Q148,70 130,62 Q104,74 74,62 Q54,70 50,94 Z" fill={look.hair} stroke={O} strokeWidth={SW} strokeLinejoin="round" />;
    // bun + long share a parted cap
    return <path d="M50,96 Q48,42 100,42 Q152,42 150,96 Q146,66 104,60 L100,70 L96,60 Q56,66 50,96 Z" fill={look.hair} stroke={O} strokeWidth={SW} strokeLinejoin="round" />;
  };
  const mouthPath = () => {
    if (mouth === "open")
      return (
        <g>
          <path d="M86,118 Q100,140 114,118 Z" fill="#5A2A2E" stroke={O} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M92,128 Q100,134 108,128 Q100,124 92,128 Z" fill="#D9767A" />
        </g>
      );
    if (mouth === "flat") return <path d="M90,123 L110,123" stroke={O} strokeWidth={3} strokeLinecap="round" fill="none" />;
    if (mouth === "worried") return <path d="M88,127 Q100,117 112,127" stroke={O} strokeWidth={3} strokeLinecap="round" fill="none" />;
    return <path d="M87,119 Q100,131 113,119" stroke={O} strokeWidth={3} strokeLinecap="round" fill="none" />;
  };
  return (
    <svg width={(size * 200) / 420} height={size} viewBox="0 0 200 420" style={{ overflow: "visible", ...style }}>
      {/* legs */}
      <rect x={70} y={250} width={28} height={128} rx={10} fill={look.pants} stroke={O} strokeWidth={SW} />
      <rect x={102} y={250} width={28} height={128} rx={10} fill={look.pants} stroke={O} strokeWidth={SW} />
      <ellipse cx={80} cy={384} rx={20} ry={10} fill={shoe} stroke={O} strokeWidth={SW} />
      <ellipse cx={120} cy={384} rx={20} ry={10} fill={shoe} stroke={O} strokeWidth={SW} />
      {/* back arm */}
      {arm(-1, armL)}
      {/* torso */}
      <path d="M60,168 Q60,150 80,148 L120,148 Q140,150 140,168 L144,272 Q100,280 56,272 Z" fill={look.top} stroke={O} strokeWidth={SW} strokeLinejoin="round" />
      {look.apron ? (
        <g stroke={O} strokeWidth={SW} strokeLinejoin="round">
          <path d="M80,160 L120,160 L122,196 L78,196 Z" fill={look.apron} />
          <path d="M70,196 L130,196 L136,282 Q100,290 64,282 Z" fill={look.apron} />
          <rect x={88} y={222} width={24} height={18} rx={3} fill="none" strokeWidth={2.5} />
        </g>
      ) : null}
      {arm(1, armR)}
      {/* head */}
      <rect x={90} y={132} width={20} height={22} fill={look.skin} stroke={O} strokeWidth={SW} />
      {hairBack()}
      <circle cx={52} cy={100} r={9} fill={look.skin} stroke={O} strokeWidth={SW} />
      <circle cx={148} cy={100} r={9} fill={look.skin} stroke={O} strokeWidth={SW} />
      <circle cx={100} cy={94} r={50} fill={look.skin} stroke={O} strokeWidth={SW} />
      {look.beard ? <path d="M56,104 Q60,150 100,152 Q140,150 144,104 Q130,124 100,126 Q70,124 56,104 Z" fill={look.hair} stroke={O} strokeWidth={SW} strokeLinejoin="round" /> : null}
      {hairFront()}
      {!flat ? (
        <>
          <circle cx={72} cy={117} r={7} fill="#E39C8F" opacity={0.45} />
          <circle cx={128} cy={117} r={7} fill="#E39C8F" opacity={0.45} />
          {pupil(82)}
          {pupil(118)}
          <path d={`M72,${browY + browTilt} Q82,${browY - 4} 92,${browY - browTilt}`} stroke={O} strokeWidth={3.5} strokeLinecap="round" fill="none" />
          <path d={`M108,${browY - browTilt} Q118,${browY - 4} 128,${browY + browTilt}`} stroke={O} strokeWidth={3.5} strokeLinecap="round" fill="none" />
          <path d="M100,104 Q96,112 101,113" stroke={O} strokeWidth={2.5} strokeLinecap="round" fill="none" />
          {look.beard ? null : mouthPath()}
          {look.glasses ? (
            <g fill="none" stroke={O} strokeWidth={3}>
              <circle cx={82} cy={100} r={15} />
              <circle cx={118} cy={100} r={15} />
              <path d="M97,99 L103,99" />
            </g>
          ) : null}
        </>
      ) : null}
    </svg>
  );
};

export const ROSA: Look = { skin: "#C98E6B", hair: "#B9B4AE", hairStyle: "bun", top: "#8C5A6E", apron: "#C8453A", pants: "#4D4552", glasses: true };
export const NEIGHBOUR_A: Look = { skin: "#8A5A3C", hair: "#2B211E", hairStyle: "curly", top: "#3F6E9C", pants: "#3E3A40" };
export const NEIGHBOUR_B: Look = { skin: "#E2B392", hair: "#C4703A", hairStyle: "long", top: "#5E8A55", apron: "#E8DCC4", pants: "#4A4A55" };
export const NEIGHBOUR_C: Look = { skin: "#B07A55", hair: "#C0612F", hairStyle: "cap", top: "#C98A2E", pants: "#3B3F4A", beard: false };
