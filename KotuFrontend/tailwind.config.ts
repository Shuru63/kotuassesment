import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      screens: {
        xs: "360px",
      },
      colors: {
        kotu: {
          navy: "#0F2A44",
          slate: "#1E3A5F",
          gold: "#D97706",
          cream: "#FAF8F5",
        },
      },
    },
  },
  plugins: [],
};

export default config;
