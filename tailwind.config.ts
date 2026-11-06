import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

const config: Config = {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { display: ["var(--font-display)", "var(--font-cairo)", "system-ui", "sans-serif"], sans: ["var(--font-cairo)", "Tajawal", "system-ui", "sans-serif"] },
      colors: {
        navy: { 950: "rgb(var(--navy-950) / <alpha-value>)", 900: "rgb(var(--navy-900) / <alpha-value>)", 800: "rgb(var(--navy-800) / <alpha-value>)", 700: "rgb(var(--navy-700) / <alpha-value>)", 600: "rgb(var(--navy-600) / <alpha-value>)" },
        candy: { pink: "#ff5eaa", cyan: "#22d3ee", orange: "#ff8a3d", lime: "#a3e635", violet: "#7c3aed" },
        royal: { 900: "#2a1260", 800: "#3b1a86", 700: "#4f24ad", 600: "#6a38d2", 500: "#8657ee" },
        pitch: { 900: "#0d3b1c", 800: "#14562a", 700: "#1b7a3a", 600: "#24a04a", 500: "#38c264" },
        gold: { 200: "#fbe9a6", 300: "#f8dd75", 400: "#f5c542", 500: "#e0a812", 600: "#b98308" },
        ink: "rgb(var(--fg) / <alpha-value>)",
        white: "rgb(var(--fg) / <alpha-value>)", // adaptive foreground: white in dark mode, navy in light mode
        pure: "#ffffff", // always white (text on coloured / artwork backgrounds)
        onaccent: "#0a0f2c", // always dark (text on gold / white badges)
        accent: "rgb(var(--accent) / <alpha-value>)",
        danger: "rgb(var(--danger) / <alpha-value>)",
        success: "rgb(var(--success) / <alpha-value>)",
        warn: "rgb(var(--warn) / <alpha-value>)",
      },
      boxShadow: {
        glow: "0 0 24px rgba(245,197,66,.45)",
        card: "0 6px 0 rgba(0,0,0,.28)",
      },
      keyframes: {
        pop: { "0%": { transform: "scale(.7)", opacity: "0" }, "70%": { transform: "scale(1.08)" }, "100%": { transform: "scale(1)", opacity: "1" } },
        floaty: { "0%,100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-4px)" } },
      },
      animation: { pop: "pop .35s ease-out both", floaty: "floaty 3s ease-in-out infinite" },
    },
  },
  plugins: [animate],
};
export default config;
