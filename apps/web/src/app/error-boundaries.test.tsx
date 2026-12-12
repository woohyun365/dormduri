import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RouteError from './error';
import GlobalError from './global-error';
import { errorCopy } from '@/screens/error';
import { createRecordingOperationalTelemetryAdapter } from '@/observability/operational/adapters/recording';
import {
  operationalTelemetry,
  setOperationalTelemetryAdapter,
} from '@/observability/operational/operational-telemetry';

vi.mock('@sentry/nextjs', () => ({
  captureException: vi.fn(),
  withScope: vi.fn(),
}));

// The global error document brings the root font variables itself; next/font runs only in the Next.js build.
vi.mock('@/styles/fonts', () => ({ fontVariablesClassName: 'font-variables' }));

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

// Static image imports are file paths in tests; the screens draw their pictures from getImageProps.
vi.mock('next/image', () => ({
  getImageProps: ({ src, alt, sizes }: { src: ImageSource; alt: string; sizes?: string }) => ({
    props: { src: srcOf(src), alt, sizes },
  }),
}));

// jsdom does not navigate, so the reload both routes call stands in.
const reloadPage = vi.hoisted(() => vi.fn());
vi.mock('@/screens/error/components/reloadPage', () => ({ reloadPage }));

describe('App Router error recovery UI', () => {
  let restoreAdapter: () => void = () => undefined;
  const recording = createRecordingOperationalTelemetryAdapter();

  beforeEach(() => {
    recording.clear();
    reloadPage.mockClear();
    restoreAdapter = setOperationalTelemetryAdapter(recording);
  });

  afterEach(() => {
    restoreAdapter();
  });

  it('route error를 기술 정보 없이 안내하고 새로고침을 기록한 뒤 page를 다시 받는다', async () => {
    const reset = vi.fn();
    const error = Object.assign(new Error('sensitive form value'), { digest: 'digest-value' });
    render(<RouteError error={error} reset={reset} />);

    const heading = screen.getByRole('heading', { name: errorCopy.route.title });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByText(/sensitive form value|digest-value/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: errorCopy.reloadLabel }));
    expect(reloadPage).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
    await operationalTelemetry.flush();
    expect(recording.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventName: 'web_runtime_error',
          source: 'route_boundary',
          recoveryAction: 'reload',
        }),
      ]),
    );
    expect(JSON.stringify(recording.events)).not.toContain('sensitive form value');
  });

  it('global error는 standalone 새로고침 UI를 렌더링하고 새로고침을 기록한 뒤 page를 다시 받는다', async () => {
    render(<GlobalError error={new TypeError('private details')} />);

    const heading = screen.getByRole('heading', { name: errorCopy.global.title });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByText('private details')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: errorCopy.reloadLabel }));
    expect(reloadPage).toHaveBeenCalledTimes(1);
    await operationalTelemetry.flush();
    expect(recording.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ source: 'global_boundary', recoveryAction: 'reload' }),
      ]),
    );
  });
});
