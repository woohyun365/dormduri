import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { seedActiveLegalDocumentsBundle } from '@/legal/test-support/legal-seed-documents';
import { signupConsentCopy } from '@/screens/auth/model/signupCopy';
import { offline, ok, refused, stubBff } from '@/settings/test-support/memberPage';
import type { SignupFlow } from '../hooks/useSignupFlow';
import { ConsentStep } from './ConsentStep';

const DOCUMENTS = 'GET /api/legal/documents/active-bundle';
const bundle = seedActiveLegalDocumentsBundle();
const unnamed = { status: 503, body: {} };

function openStep(...replies: Parameters<typeof stubBff>[0][string]) {
  const calls = stubBff({ [DOCUMENTS]: replies });
  const flow = {
    readDocuments: vi.fn(),
    dropConsent: vi.fn(),
    changeChecks: vi.fn(),
    goNext: vi.fn(),
    goBack: vi.fn(),
    consent: { checks: { age: false, terms: false, privacy: false } },
    state: { requiresLegalReconfirmation: false, hasMoved: false },
  };
  const view = render(<ConsentStep flow={flow as unknown as SignupFlow} />);
  return { calls, flow, ...view };
}
const failure = () => screen.queryByText(signupConsentCopy.loadFailed.title);

afterEach(() => vi.unstubAllGlobals());

describe('the documents of the consent step', () => {
  it.each([
    ['no answer', offline],
    ['a server before the BFF', unnamed],
  ])('are read on by themselves after %s, with the consent kept', async (_, lost) => {
    const { calls, flow } = openStep(lost, ok(bundle));
    await waitFor(() => expect(calls).toHaveLength(1));
    await act(async () => undefined);
    expect(failure()).toBeNull();

    act(() => void window.dispatchEvent(new Event('online')));
    expect(await screen.findByLabelText(signupConsentCopy.all)).toBeInTheDocument();
    expect(flow.readDocuments).toHaveBeenCalledExactlyOnceWith(bundle);
    expect(flow.dropConsent).not.toHaveBeenCalled();
  });

  it.each([
    ['refuses', refused(503, 'LEGAL_DOCUMENT_BUNDLE_UPSTREAM_UNAVAILABLE')],
    ['answers what is no bundle', ok({})],
  ])('stop the step when the service %s', async (_, reply) => {
    const { calls, flow } = openStep(reply);
    expect(await screen.findByRole('alert')).toHaveTextContent(signupConsentCopy.loadFailed.title);
    expect(flow.dropConsent).toHaveBeenCalledOnce();
    expect(calls).toHaveLength(1);
  });

  it('are asked for no more once the step is left', async () => {
    const { calls, flow, unmount } = openStep(offline, ok(bundle));
    await waitFor(() => expect(calls).toHaveLength(1));
    unmount();
    act(() => void window.dispatchEvent(new Event('online')));
    await act(async () => undefined);
    expect(calls).toHaveLength(1);
    expect(flow.readDocuments).not.toHaveBeenCalled();
  });
});
