import { loadFont as loadHanken } from "@remotion/google-fonts/HankenGrotesk";
import { loadFont as loadMono } from "@remotion/google-fonts/DMMono";

const hanken = loadHanken("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] });
const mono = loadMono("normal", { weights: ["400", "500"], subsets: ["latin"] });

export const FONT = hanken.fontFamily;
export const MONO = mono.fontFamily;

/** Brand tokens, from src/styles/globals.css in the app. */
export const C = {
  bg: "#F4EFE6",
  paper: "#FFFDF8",
  ink: "#1C1B19",
  ink2: "#5C5850",
  ink3: "#8F897E",
  line: "#E4DCCD",
  line2: "#D6CEBD",
  well: "#EDE7DA",
  butter: "#F0DC98",
  caption: "#FFC93C",
  peach: "#EDC9B4",
  sage: "#C8D6BF",
  sky: "#C2D3E2",
  rose: "#E6C8CB",
  sand: "#DDD1BA",
  bad: "#B5543C",
  /** Film outline colour (the films use a warm plum-black line). */
  outline: "#2D2430",
};

/** 8-pt spacing scale. */
export const S = (n: number) => n * 8;

/** Model family colours: the app's --f-* tokens (src/styles/globals.css). */
export const FAMILY: Record<string, { bg: string; dot: string }> = {
  claude: { bg: "#EDC9B4", dot: "#C0663F" },
  deepseek: { bg: "#C2D3E2", dot: "#4F7CAE" },
  glm: { bg: "#C8D6BF", dot: "#5F8F55" },
  kimi: { bg: "#E6C8CB", dot: "#9A5D86" },
  other: { bg: "#DDD1BA", dot: "#8F897E" },
};

export const shadow = "0 1px 0 rgba(28,27,25,0.04), 0 12px 32px -12px rgba(28,27,25,0.18)";
export const shadowLg = "0 2px 0 rgba(28,27,25,0.04), 0 40px 80px -32px rgba(28,27,25,0.28)";
