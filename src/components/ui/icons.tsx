/** Inline icons (24 grid, round caps). */
import type { ReactNode } from "react";

function Ic({ size = 14, w = 1.8, children }: { size?: number; w?: number; children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={w}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export const IconArrow = () => (
  <Ic w={2}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Ic>
);
export const IconLeft = () => (
  <Ic>
    <path d="M15 6l-6 6 6 6" />
  </Ic>
);
export const IconX = ({ size = 11 }: { size?: number }) => (
  <Ic size={size} w={2}>
    <path d="M7 7l10 10M17 7L7 17" />
  </Ic>
);
export const IconPlus = ({ size = 13 }: { size?: number }) => (
  <Ic size={size}>
    <path d="M12 6v12M6 12h12" />
  </Ic>
);
export const IconPlusLarge = () => (
  <Ic size={20} w={1.5}>
    <path d="M12 5v14M5 12h14" />
  </Ic>
);
export const IconCheck = () => (
  <Ic size={10} w={3}>
    <path d="M6 12.5l4 4 8-9" />
  </Ic>
);
export const IconList = () => (
  <Ic size={16}>
    <path d="M9 7h10M9 12h10M9 17h10M5 7h.01M5 12h.01M5 17h.01" />
  </Ic>
);
export const IconUpload = () => (
  <Ic>
    <path d="M12 16V5M7 10l5-5 5 5M5 19h14" />
  </Ic>
);
export const IconUndo = () => (
  <Ic size={15}>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 010 12h-3" />
  </Ic>
);
export const IconRedo = () => (
  <Ic size={15}>
    <path d="M15 14l5-5-5-5" />
    <path d="M20 9H10a6 6 0 000 12h3" />
  </Ic>
);
export const IconPlay = ({ size = 12 }: { size?: number }) => (
  <Ic size={size}>
    <path d="M8 5l11 7-11 7z" fill="currentColor" stroke="none" />
  </Ic>
);
export const IconPause = ({ size = 12 }: { size?: number }) => (
  <Ic size={size}>
    <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none" />
  </Ic>
);
export const IconBigPlay = () => (
  <Ic size={20}>
    <path d="M9 6l10 6-10 6z" fill="currentColor" stroke="none" />
  </Ic>
);
export const IconRetry = () => (
  <Ic size={14}>
    <path d="M4 12a8 8 0 0113.7-5.6L20 8.7" />
    <path d="M20 4v4.7h-4.7" />
    <path d="M20 12a8 8 0 01-13.7 5.6L4 15.3" />
  </Ic>
);

/** Progress ring: the only looping thing in the interface. `value` 0..1, or undefined for indeterminate. */
export function Ring({ value, size = 18 }: { value?: number; size?: number }) {
  const C = 2 * Math.PI * 11;
  const v = value === undefined ? 0.7 : Math.max(0.04, Math.min(1, value));
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 30 30"
      aria-hidden="true"
      className={value === undefined ? "ring-spin" : undefined}
    >
      <circle cx="15" cy="15" r="11" fill="none" stroke="var(--line)" strokeWidth="4" />
      <circle
        cx="15"
        cy="15"
        r="11"
        fill="none"
        stroke="var(--ink)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${v * C} ${C}`}
        transform="rotate(-90 15 15)"
      />
    </svg>
  );
}

/** Three planes standing apart (the depth view). */
export const IconDepth = ({ size = 16 }: { size?: number }) => (
  <Ic size={size} w={1.6}>
    <path d="M4 7.5l5-3v12l-5 3z" />
    <path d="M10.5 6l5-3v12l-5 3z" />
    <path d="M17 4.5l3-1.8v12l-3 1.8" />
  </Ic>
);

/** 16-grid icons. */
function I16({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}
export const IconScript = () => (
  <I16>
    <path d="M3.5 4h9M3.5 8h9M3.5 12h5.5" />
  </I16>
);
export const IconCast = () => (
  <I16>
    <circle cx="8" cy="5.4" r="2.4" />
    <path d="M3.2 13.2c.5-2.4 2.4-3.8 4.8-3.8s4.3 1.4 4.8 3.8" />
  </I16>
);
export const IconScenes = () => (
  <I16>
    <rect x="2.5" y="3.5" width="11" height="9" rx="1.5" />
    <path d="M6.8 6.3v3.4L9.8 8z" />
  </I16>
);
export const IconExport = () => (
  <I16>
    <path d="M8 2.8v7.4M5 7.4l3 3 3-3M3.2 13.2h9.6" />
  </I16>
);
export const IconSend = () => (
  <I16>
    <path d="M8 12.5v-9M4.5 7 8 3.5 11.5 7" />
  </I16>
);
export const IconNext = () => (
  <I16>
    <path d="M3.5 8h9M9 4.5 12.5 8 9 11.5" />
  </I16>
);
export const IconLayers = () => (
  <I16>
    <path d="M2.5 5 8 2.5 13.5 5 8 7.5zM2.5 8 8 10.5 13.5 8M2.5 11 8 13.5 13.5 11" />
  </I16>
);
/** The agent panel: a box with its right column. */
export const IconPanel = () => (
  <I16>
    <rect x="2.5" y="3" width="11" height="10" rx="1.5" />
    <path d="M9.5 3v10" />
  </I16>
);
export const IconChevron = ({ open }: { open?: boolean }) => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false" style={{ transform: open ? "rotate(90deg)" : undefined, transition: "transform 160ms" }}>
    <path d="M3.5 2l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
