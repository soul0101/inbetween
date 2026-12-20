import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Keep reproducible lab screenshots free of the dev overlay badge.
  devIndicators: false,
  // The samples live on the landing page now; keep old links working.
  async redirects() {
    return [{ source: "/samples", destination: "/", permanent: false }];
  },
  // Recorded runs are read from disk at request time (replay provider, /lab), so ship them with the routes.
  outputFileTracingIncludes: {
    "/api/studio/*": ["./fixtures/replay*/**/*.json"],
    "/lab": ["./fixtures/*/project.json"],
  },
  // The demo film's source is a separate package; keep it out of every server bundle.
  outputFileTracingExcludes: {
    "/*": ["./video/**/*"],
  },
};

export default nextConfig;
