import type { ConfigType } from '@nestjs/config';
import {
  describeRuntimeEnvironmentPreparationFailure,
  prepareRuntimeEnvironment,
} from './platform/runtime/bootstrap/prepare-runtime-environment.js';

async function bootstrap() {
  await prepareRuntimeEnvironment(process.env);
  const [
    { NestFactory },
    { AppModule },
    { default: appConfig },
    { default: httpConfig, readHttpTrustProxy },
    { createHttpAdapter },
    { AppLoggerService },
    { configureHttpRuntime },
    { default: realtimePlatformConfig },
    { RealtimeIoAdapter },
    { RealtimeMetricsService },
    { RealtimeClusterAdapterService },
    { BackgroundJobLockService },
    { listenToProcessSignals },
  ] = await Promise.all([
    import('@nestjs/core'),
    import('./app.module.js'),
    import('#platform/runtime/app.config.js'),
    import('#platform/http/http.config.js'),
    import('#platform/http/http-adapter.js'),
    import('#platform/observability/logging/app-logger.service.js'),
    import('#platform/http/http-runtime.js'),
    import('#platform/realtime/realtime-platform.config.js'),
    import('#platform/realtime/transport/realtime-io.adapter.js'),
    import('#platform/realtime/observability/realtime.metrics.js'),
    import('#platform/realtime/transport/realtime-cluster-adapter.service.js'),
    import('#platform/background-jobs/background-job-lock.service.js'),
    import('#platform/background-jobs/hand-over-signal.js'),
  ]);
  // The adapter reads the trust-proxy env with the HTTP config reader, after the environment is prepared.
  const httpAdapter = createHttpAdapter(readHttpTrustProxy(process.env));
  const app = await NestFactory.create(AppModule, httpAdapter, { bufferLogs: true });
  try {
    app.useLogger(app.get(AppLoggerService));
    const appSettings = app.get<ConfigType<typeof appConfig>>(appConfig.KEY);
    const httpSettings = app.get<ConfigType<typeof httpConfig>>(httpConfig.KEY);
    const realtimeSettings = app.get<ConfigType<typeof realtimePlatformConfig>>(
      realtimePlatformConfig.KEY,
    );
    const realtimeMetrics = app.get(RealtimeMetricsService);
    const clusterAdapter = app.get(RealtimeClusterAdapterService);
    app.useWebSocketAdapter(
      new RealtimeIoAdapter(app, realtimeSettings, realtimeMetrics, clusterAdapter),
    );
    configureHttpRuntime(app, httpSettings);
    listenToProcessSignals(app, app.get(BackgroundJobLockService));
    await app.listen(appSettings.port);
  } catch (error) {
    await app.close();
    throw error;
  }
}

try {
  await bootstrap();
} catch (error) {
  const failure = describeRuntimeEnvironmentPreparationFailure(error);
  process.stderr.write(
    `${JSON.stringify({ level: 'error', event: 'api_bootstrap_failed', ...failure })}\n`,
  );
  process.exitCode = 1;
}
