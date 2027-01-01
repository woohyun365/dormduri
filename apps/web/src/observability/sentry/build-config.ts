import type { SentryBuildOptions } from '@sentry/nextjs/config';

export type SentryBuildConfig = Readonly<{
  sourceMapsRequested: boolean;
  sourceMapsEnabled: boolean;
  release: string;
  options: SentryBuildOptions;
}>;

type SentryBuildEnv = Readonly<Record<string, string | undefined>>;

function value(rawEnv: SentryBuildEnv, key: string): string | undefined {
  const candidate = rawEnv[key]?.trim();
  return candidate && candidate.length > 0 ? candidate : undefined;
}

// build는 Sentry에 아무것도 보내지 않는다. gate(업로드·release evidence 승인 flag와 client·server release 일치)가 열리면
// debug ID를 넣은 `.map`을 만들어 남기고, image build가 그것을 내보내기 target으로 옮긴 뒤 CD의 upload job이 올린다
// (infra/observability/runbooks/browser-sentry.md Build·CI secret 경계). 닫히면 debug ID를 만들지 않고, browser `.map`은
// `next build` 바로 뒤의 고지 파일 script(scripts/write-open-source-licenses.mjs)가 읽고 지우며,
// Turbopack이 만드는 server `.map`은 image build가 내보내지 않고 지운다(Dockerfile build stage가 이 함수로 같은 판정을 다시 낸다).
export function resolveSentryBuildConfig(rawEnv: SentryBuildEnv): SentryBuildConfig {
  const sourceMapsRequested = rawEnv.SENTRY_SOURCE_MAP_UPLOAD_ENABLED === '1';
  const evidenceApproved = rawEnv.SENTRY_RELEASE_EVIDENCE_APPROVED === '1';
  const serverRelease = value(rawEnv, 'SENTRY_RELEASE');
  const publicRelease = value(rawEnv, 'NEXT_PUBLIC_WEB_RELEASE');
  const release = serverRelease ?? publicRelease ?? 'development';
  const sourceMapsEnabled = Boolean(
    sourceMapsRequested &&
    evidenceApproved &&
    serverRelease &&
    publicRelease &&
    serverRelease === publicRelease &&
    release !== 'development',
  );

  return {
    sourceMapsRequested,
    sourceMapsEnabled,
    release,
    options: {
      telemetry: false,
      silent: true,
      release: { name: release, create: false, finalize: false },
      sourcemaps: sourceMapsEnabled
        ? { upload: false, delete: false }
        : { upload: false, injectDebugIds: false },
      webpack: {
        treeshake: {
          removeDebugLogging: true,
          excludeReplayIframe: true,
          excludeReplayShadowDOM: true,
          excludeReplayCompressionWorker: true,
        },
        reactComponentAnnotation: { enabled: false },
      },
    },
  };
}
