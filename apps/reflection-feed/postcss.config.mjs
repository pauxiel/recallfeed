// Tailwind CSS v4 through PostCSS, which Next.js runs for the app's CSS (the same Tailwind version as
// DevRecall). The theme itself lives in src/app/globals.css.
const config = {
  plugins: { "@tailwindcss/postcss": {} },
};

export default config;
