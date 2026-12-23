import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";

// Gives `next dev` local versions of the Worker bindings through getCloudflareContext(). Remote bindings
// stay off: the Workers AI binding is remote-only, and connecting it would make every build open a
// session to the deployed Worker, which sits behind Cloudflare Access and refuses it. The deployed
// Worker still gets the real AI binding from wrangler.jsonc.
initOpenNextCloudflareForDev({ remoteBindings: false });

const nextConfig: NextConfig = {
  // The shared packages are consumed as TypeScript source (their `main` is `src/index.ts`).
  transpilePackages: ["@recallfeed/api", "@recallfeed/core", "@recallfeed/database", "@recallfeed/feed-engine", "@recallfeed/connectors"],
};

export default nextConfig;
