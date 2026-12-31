import { withSentryConfig } from '@sentry/nextjs/config';
import type { NextConfig } from 'next';
import { reactCompilerOptions } from './react-compiler.config';
import { resolveSentryBuildConfig } from './src/observability/sentry/build-config';
import { buildSentryCsp } from './src/observability/sentry/csp';

// build env 목록은 업로드·evidence 승인 flag와 release 둘뿐이다. 업로드 token·조직·project는 build에 들어오지 않는다.
const sentryBuild = resolveSentryBuildConfig({
  SENTRY_SOURCE_MAP_UPLOAD_ENABLED: process.env.SENTRY_SOURCE_MAP_UPLOAD_ENABLED,
  SENTRY_RELEASE_EVIDENCE_APPROVED: process.env.SENTRY_RELEASE_EVIDENCE_APPROVED,
  SENTRY_RELEASE: process.env.SENTRY_RELEASE,
  NEXT_PUBLIC_WEB_RELEASE: process.env.NEXT_PUBLIC_WEB_RELEASE,
});

const nextConfig: NextConfig = {
  // Agent instructions live in the repository root AGENTS.md, so keep `next dev` from generating apps/web/AGENTS.md.
  // With false, the next `next dev` also removes the managed block (and a file that held only that block).
  agentRules: false,
  allowedDevOrigins: ['127.0.0.1'],
  typedRoutes: true,
  output: 'standalone',
  reactCompiler: reactCompilerOptions,
  // scripts/write-open-source-licenses.mjs reads the packages in the browser's files from these maps right after the
  // build, and takes the maps out again unless the gate above (sourceMapsEnabled) is open.
  productionBrowserSourceMaps: true,
  typescript: {
    tsconfigPath: 'tsconfig.product.json',
  },
  experimental: {
    // Writes a separate block to the same AGENTS.md, so `agentRules` does not cover it. Off also drops the upgrade
    // reminder that stops an agent's first `next dev` or `next build`; Renovate owns Next.js updates.
    agentUpgrade: false,
    webVitalsAttribution: ['CLS', 'INP', 'LCP'],
  },
  async headers() {
    const sentryCsp = buildSentryCsp(process.env);
    if (!sentryCsp) return [];
    return [
      {
        source: '/:path*',
        headers: [{ key: 'Content-Security-Policy', value: sentryCsp }],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, sentryBuild.options);
