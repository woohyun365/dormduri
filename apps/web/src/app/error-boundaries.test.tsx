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

describe('App Router error recovery UI', () => {
  let restoreAdapter: () => void = () => undefined;
  const recording = createRecordingOperationalTelemetryAdapter();

  beforeEach(() => {
    recording.clear();
    restoreAdapter = setOperationalTelemetryAdapter(recording);
  });

  afterEach(() => {
    restoreAdapter();
  });

  it('route error를 기술 정보 없이 안내하고 reset을 호출한다', async () => {
    const reset = vi.fn();
    const error = Object.assign(new Error('sensitive form value'), { digest: 'digest-value' });
    render(<RouteError error={error} reset={reset} />);

    const heading = screen.getByRole('heading', { name: errorCopy.route.title });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByText(/sensitive form value|digest-value/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: errorCopy.route.actionLabel }));
    expect(reset).toHaveBeenCalledTimes(1);
    await operationalTelemetry.flush();
    expect(recording.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventName: 'web_runtime_error',
          source: 'route_boundary',
          recoveryAction: 'retry',
        }),
      ]),
    );
    expect(JSON.stringify(recording.events)).not.toContain('sensitive form value');
  });

  it('global error는 standalone 새로고침 UI를 렌더링한다', async () => {
    render(<GlobalError error={new TypeError('private details')} />);

    const heading = screen.getByRole('heading', { name: errorCopy.global.title });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.getByRole('button', { name: errorCopy.global.actionLabel })).toBeInTheDocument();
    expect(screen.queryByText('private details')).not.toBeInTheDocument();
  });
});
