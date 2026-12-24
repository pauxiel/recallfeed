/**
 * Uploads pictures from your computer to ReflectionFeed's picture bucket, for a category, one heading,
 * or any card. Run it on a Mac from `apps/reflection-feed` with Wrangler logged in:
 *
 *   pnpm pictures:import --category "Finance" ~/Downloads/finance/*.png
 *   pnpm pictures:import --category "Bible study" --heading "word for new season" "word for new season.png"
 *   pnpm pictures:import --any ~/Downloads/sunrise.png
 *   pnpm pictures:import --only-own "Easypeasy notes"
 *
 * Each picture is first shrunk to a JPEG of at most 1600 pixels on its longest side with macOS `sips`
 * (your original file is never changed), then uploaded with `wrangler r2 object put --remote`.
 * Uploaded pictures are not shown on cards. They stay in the photo library until a card is chosen in the app.
 * `--only-own <category>` still records the old setting file, but the app no longer uses it to place pictures.
 * `--dry-run` prints what would be uploaded and uploads nothing.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { parsePictureSettings, pictureKey } from "../src/pictures";
import { SETTINGS_KEY } from "../src/picture-store";

/** The bucket named in wrangler.jsonc. `--bucket` overrides it. */
const DEFAULT_BUCKET = "reflection-feed-images";
/** The same limit the app's upload uses. */
const MAX_BYTES = 950 * 1024;

type Options = {
  bucket: string;
  category: string | null;
  heading: string | null;
  any: boolean;
  onlyOwn: string | null;
  dryRun: boolean;
  files: string[];
};

function parseArgs(args: string[]): Options {
  const options: Options = { bucket: DEFAULT_BUCKET, category: null, heading: null, any: false, onlyOwn: null, dryRun: false, files: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    const value = (): string => {
      const next = args[++i];
      if (next === undefined) {
        throw new Error(`${arg} needs a value`);
      }
      return next;
    };
    if (arg === "--") continue;
    else if (arg === "--category") options.category = value();
    else if (arg === "--heading") options.heading = value();
    else if (arg === "--any") options.any = true;
    else if (arg === "--only-own") options.onlyOwn = value();
    else if (arg === "--bucket") options.bucket = value();
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}`);
    else options.files.push(arg);
  }
  if (options.files.length > 0 && options.any === (options.category !== null)) {
    throw new Error("Give exactly one of --category <name> or --any for the pictures.");
  }
  if (options.any && options.heading !== null) {
    throw new Error("--heading needs --category, not --any.");
  }
  if (options.files.length === 0 && options.onlyOwn === null) {
    throw new Error("Nothing to do: give picture files, or --only-own <category>.");
  }
  return options;
}

function wrangler(args: string[], input?: string): string {
  return execFileSync("npx", ["wrangler", ...args], { encoding: "utf8", input, stdio: input === undefined ? ["ignore", "pipe", "pipe"] : ["pipe", "pipe", "pipe"] });
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  const work = mkdtempSync(join(tmpdir(), "rf-pictures-"));
  try {
    for (const file of options.files) {
      const out = join(work, `${crypto.randomUUID()}.jpg`);
      execFileSync("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "80", "-Z", "1600", file, "--out", out], { stdio: "ignore" });
      const size = statSync(out).size;
      if (size > MAX_BYTES) {
        console.log(`skipped ${basename(file)}: still ${Math.round(size / 1024)} KB after shrinking`);
        continue;
      }
      const key = pictureKey({ category: options.any ? null : options.category, heading: options.heading }, crypto.randomUUID(), "jpg");
      if (key === null) {
        throw new Error("The category or heading needs at least one letter or number.");
      }
      if (options.dryRun) {
        console.log(`would upload ${basename(file)} (${Math.round(size / 1024)} KB) as ${key}`);
        continue;
      }
      wrangler(["r2", "object", "put", `${options.bucket}/${key}`, "--file", out, "--content-type", "image/jpeg", "--remote"]);
      console.log(`uploaded ${basename(file)} (${Math.round(size / 1024)} KB) as ${key}`);
    }

    if (options.onlyOwn !== null) {
      let current = null;
      try {
        current = wrangler(["r2", "object", "get", `${options.bucket}/${SETTINGS_KEY}`, "--remote", "--pipe"]);
      } catch {
        current = null; // no settings file yet
      }
      const settings = parsePictureSettings(current);
      const next = { onlyOwn: [...new Set([...settings.onlyOwn, ...parsePictureSettings(JSON.stringify({ onlyOwn: [options.onlyOwn] })).onlyOwn])] };
      if (options.dryRun) {
        console.log(`would save settings ${JSON.stringify(next)}`);
      } else {
        const file = join(work, "pictures.json");
        writeFileSync(file, JSON.stringify(next));
        wrangler(["r2", "object", "put", `${options.bucket}/${SETTINGS_KEY}`, "--file", file, "--content-type", "application/json", "--remote"]);
        console.log(`saved settings ${readFileSync(file, "utf8")}`);
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
