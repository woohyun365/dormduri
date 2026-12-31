import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ImgHTMLAttributes } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalDocumentKind, type LegalRevisionNotice } from '@repo/legal-contract';
import { brandName } from '@/screens/ui/brand';
import { formatLegalDate } from '@/screens/ui/model/legalDates';
import { revisionNoticeCopy } from '@/screens/ui/model/revisionNotices';
import { INTERNAL_COPY_PATTERN } from '@/screens/ui/test-support/userCopyChecks';
import { LandingScreen } from './LandingScreen';
import {
  beforeStack,
  flowStepOrder,
  flowSteps,
  flowStepsLabel,
  heroAsk,
  landingCopy,
  landingSectionIds,
  roomCopy,
} from './model/landingCopy';
import { exampleScreens } from './model/exampleScreens';
import { roomHabits } from './model/roomHabits';
import { LANDING_POLICY_COPY, LANDING_SURFACE_SECTION_IDS } from './model/landingPolicyCopy';

type ImageSource = string | { src: string };
const srcOf = (src: ImageSource) => (typeof src === 'string' ? src : src.src);

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    className,
  }: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: ImageSource }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={srcOf(src)} alt={alt} className={className} />
  ),
  getImageProps: ({ src, alt, sizes }: { src: ImageSource; alt: string; sizes?: string }) => ({
    props: { src: srcOf(src), srcSet: srcOf(src), alt, sizes },
  }),
}));

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  // Reduced motion keeps the question box still, so the render is stable.
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query.includes('reduce'),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
  vi.stubGlobal('IntersectionObserver', NoopObserver);
  vi.stubGlobal('ResizeObserver', NoopObserver);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The page's own header and footer: the community post window has an article header and footer too,
// which jsdom also counts as banner and contentinfo.
function pageLandmark(role: 'banner' | 'contentinfo') {
  const [landmark, ...others] = screen
    .getAllByRole(role)
    .filter((element) => !element.closest('article'));
  expect(others, role).toHaveLength(0);
  return landmark!;
}

const linksTo = (href: string) =>
  screen.getAllByRole('link').filter((link) => link.getAttribute('href') === href);

describe('LandingScreen', () => {
  it('shows each policy notice in every surface its contract requires', () => {
    render(<LandingScreen />);

    for (const notice of LANDING_POLICY_COPY) {
      for (const surface of notice.requiredSurface) {
        const area = document.getElementById(LANDING_SURFACE_SECTION_IDS[surface]);
        expect(area, `${notice.id} needs #${LANDING_SURFACE_SECTION_IDS[surface]}`).not.toBeNull();
        expect(
          within(area!).getAllByText(new RegExp(escape(notice.testAnchor))).length,
          `${notice.id} in ${surface}`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it('keeps one page header, one main and one page footer, with the hero title as the only h1', () => {
    render(<LandingScreen />);

    expect(pageLandmark('banner').tagName).toBe('HEADER');
    expect(pageLandmark('contentinfo').tagName).toBe('FOOTER');
    expect(screen.getAllByRole('main')).toHaveLength(1);
    const { lead, accent, rest } = landingCopy.heroTitle;
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(`${lead} ${accent}${rest}`);
  });

  it('names the sign-up action one way and sends it to /signup; the header keeps its short name', () => {
    render(<LandingScreen />);

    // Every link to an action carries that action's one name, wherever it is and however many there are.
    const header = pageLandmark('banner');
    const signups = linksTo('/signup');
    expect(signups.length).toBeGreaterThan(0);
    for (const link of signups) {
      expect(link).toHaveAccessibleName(
        header.contains(link) ? landingCopy.startLabel : landingCopy.primaryCtaLabel,
      );
    }
    expect(within(header).getByRole('link', { name: landingCopy.startLabel })).toHaveAttribute(
      'href',
      '/signup',
    );
    const hero = document.getElementById(LANDING_SURFACE_SECTION_IDS.hero)!;
    expect(within(hero).getByRole('link', { name: landingCopy.primaryCtaLabel })).toHaveAttribute(
      'href',
      '/signup',
    );
    const logins = linksTo('/login');
    expect(logins.length).toBeGreaterThan(0);
    for (const link of logins) expect(link).toHaveAccessibleName(landingCopy.loginLabel);
  });

  it('links the header logo home under the service name; the footer logo stays a picture', () => {
    render(<LandingScreen />);

    expect(within(pageLandmark('banner')).getByRole('link', { name: brandName })).toHaveAttribute(
      'href',
      '/',
    );
    const footer = pageLandmark('contentinfo');
    expect(within(footer).getByRole('img', { name: brandName })).toBeInTheDocument();
    expect(within(footer).queryByRole('link', { name: brandName })).toBeNull();
  });

  it('scrolls back to the top when the header logo is clicked on the landing itself', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<LandingScreen />);

    fireEvent.click(within(pageLandmark('banner')).getByRole('link', { name: brandName }));
    // Reduced motion (stubbed above) scrolls at once.
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('drops a #section from the address when the header logo takes the landing back to the top', () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    window.history.replaceState(null, '', '/?from=share#search');
    render(<LandingScreen />);

    fireEvent.click(within(pageLandmark('banner')).getByRole('link', { name: brandName }));
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
      '/?from=share',
    );
    window.history.replaceState(null, '', '/');
  });

  it('shows the three steps as an order with the current one marked, not as links', () => {
    render(<LandingScreen />);

    const orders = screen.getAllByRole('list', { name: flowStepsLabel });
    expect(orders).toHaveLength(flowStepOrder.length);
    orders.forEach((order, index) => {
      expect(within(order).queryAllByRole('link')).toHaveLength(0);
      const current = order.querySelector('[aria-current="step"]');
      expect(current).toHaveTextContent(flowSteps[flowStepOrder[index]!].label);
    });
  });

  it('gives every hero question a section to go to and moves focus there with the view', () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      render(<LandingScreen />);

      for (const { target } of heroAsk.items) {
        const section = document.getElementById(landingSectionIds[target]);
        expect(section, target).not.toBeNull();
        expect(section, target).toHaveAttribute('tabindex', '-1');
      }
      const hero = document.getElementById(LANDING_SURFACE_SECTION_IDS.hero)!;
      // Reduced motion keeps the first question on the box.
      fireEvent.click(
        within(hero).getByRole('button', { name: new RegExp(escape(heroAsk.goLabel)) }),
      );
      const first = document.getElementById(landingSectionIds[heroAsk.items[0].target]);
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(first);
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('links the terms and privacy pages and shows the external inquiry address as text', () => {
    render(<LandingScreen />);

    const footer = pageLandmark('contentinfo');
    expect(
      within(footer).getByRole('link', { name: landingCopy.footer.termsLabel }),
    ).toHaveAttribute('href', '/terms');
    expect(
      within(footer).getByRole('link', { name: landingCopy.footer.privacyLabel }),
    ).toHaveAttribute('href', '/privacy');
    const address = footer.querySelector('address');
    expect(address).not.toBeNull();
    expect(address).toHaveTextContent(landingCopy.footer.inquiryAddress);
    expect(address!.querySelector('a')).toBeNull();
  });

  it('shows the published questions with the way to the help center, and no section without one', () => {
    const { unmount } = render(
      <LandingScreen
        faqs={[{ id: 'f1', question: '누가 쓸 수 있나요?', answer: '재학생이에요.' }]}
      />,
    );
    const faq = screen.getByRole('region', { name: landingCopy.faqTitle });
    expect(within(faq).getByText('누가 쓸 수 있나요?')).toBeInTheDocument();
    expect(within(faq).getByRole('link', { name: landingCopy.faqMore })).toHaveAttribute(
      'href',
      '/support',
    );
    unmount();

    render(<LandingScreen />);
    expect(screen.queryByRole('region', { name: landingCopy.faqTitle })).toBeNull();
    expect(
      within(pageLandmark('contentinfo')).getByRole('link', {
        name: landingCopy.footer.supportLabel,
      }),
    ).toHaveAttribute('href', '/support');
  });

  it('marks the example community post as an example', () => {
    render(<LandingScreen />);

    const post = screen.getByRole('article');
    expect(within(post).getByRole('heading', { level: 3 })).toHaveTextContent(
      landingCopy.exampleTag,
    );
  });

  it('draws every screen of the service as an example, read out in one sentence', () => {
    render(<LandingScreen />);

    for (const { label } of Object.values(exampleScreens)) {
      const drawing = screen.getByRole('img', { name: label });
      expect(label).toContain(landingCopy.exampleTag);
      // The word is only said, not shown.
      const frame = drawing.closest('figure') ?? drawing.parentElement!;
      expect(within(frame).queryByText(landingCopy.exampleTag)).toBeNull();
      // A drawing has nothing to press or to jump to.
      expect(drawing.querySelector('a, button, input, h1, h2, h3, h4')).toBeNull();
      expect(drawing.textContent).not.toBe('');
    }
  });

  it('links the notices, which open without a login, at the foot of the page', () => {
    render(<LandingScreen />);

    expect(
      within(pageLandmark('contentinfo')).getByRole('link', {
        name: landingCopy.footer.noticesLabel,
      }),
    ).toHaveAttribute('href', '/notices');
  });

  it('brings a 무엇이 다른가요 window to the front only with its switch, not by hover or a tap on it', () => {
    render(<LandingScreen />);

    const switches = screen.getByRole('group', { name: beforeStack.switchLabel });
    // Each tab shows its time word; its name also says the window it brings forward.
    const postSwitch = within(switches).getByRole('button', {
      name: `${beforeStack.labels.post} · ${beforeStack.windows.post}`,
    });
    const serviceSwitch = within(switches).getByRole('button', {
      name: `${beforeStack.labels.service} · ${beforeStack.windows.service}`,
    });
    // The window that holds the post; data-back marks the window behind.
    const postWindow = screen.getByRole('article').closest('[data-back]');
    expect(postWindow).not.toBeNull();

    // A finger dragging the page down over the post must leave the service window in front.
    fireEvent.mouseEnter(postWindow!);
    fireEvent.pointerDown(postWindow!);
    fireEvent.click(postWindow!);
    expect(serviceSwitch).toHaveAttribute('aria-pressed', 'true');
    expect(postWindow).toHaveAttribute('data-back');

    fireEvent.click(postSwitch);
    expect(postSwitch).toHaveAttribute('aria-pressed', 'true');
    expect(postWindow).not.toHaveAttribute('data-back');
  });

  it('changes the two answers over the room with the habit the visitor picks, and says them', () => {
    render(<LandingScreen />);

    const habits = screen.getByRole('group', { name: roomCopy.pickLabel });
    const room = habits.closest('section')!;
    // The answers are examples and said to be.
    const answers = within(room).getByRole('group', { name: landingCopy.exampleTag });
    // What the room shows by itself is not spoken.
    const said = within(room).getByRole('status');
    expect(said).toBeEmptyDOMElement();
    for (const habit of roomHabits) {
      const button = within(habits).getByRole('button', { name: habit.label });
      fireEvent.click(button);
      expect(button).toHaveAttribute('aria-pressed', 'true');
      expect(within(habits).getAllByRole('button', { pressed: true })).toHaveLength(1);
      expect(answers).toHaveTextContent(
        `${roomCopy.mine} ${habit.mine}${roomCopy.theirs} ${habit.theirs}`,
      );
      // Each answer with whose it is.
      expect(said).toHaveTextContent(
        `${roomCopy.mine} ${habit.mine} ${roomCopy.theirs} ${habit.theirs}`,
      );
    }
  });

  // That it stops them is in components/film/landingFilm.test.tsx.
  it('has the one pause switch in the hero and in the room', () => {
    render(<LandingScreen />);

    const pauses = screen.getAllByRole('button', { name: landingCopy.pauseLabel });
    expect(pauses).toHaveLength(2);
    fireEvent.click(pauses[1]!);
    expect(screen.queryByRole('button', { name: landingCopy.pauseLabel })).toBeNull();
    expect(screen.getAllByRole('button', { name: landingCopy.playLabel })).toHaveLength(2);
  });

  it('calls no runtime API and shows no internal wording', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { container } = render(<LandingScreen />);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(container.textContent).not.toMatch(/draft|scope|capability|registration|round-\d/i);
    expect(container).not.toHaveTextContent(INTERNAL_COPY_PATTERN);
  });
  describe('the revision line (D-LU17)', () => {
    const scheduled = (
      kind: LegalRevisionNotice['kind'],
      versionKey: string,
    ): LegalRevisionNotice => ({
      kind,
      versionKey,
      status: 'scheduled',
      appliesFrom: versionKey,
      appliesUntil: null,
      changeSummary: '변경 요약',
      consentRequired: false,
    });
    const band = () =>
      screen.queryByRole('complementary', { name: revisionNoticeCopy.regionLabel });

    it('shows one revision line per scheduled public document (D-LU17)', () => {
      render(
        <LandingScreen
          revisionNotices={[
            scheduled(LegalDocumentKind.TERMS_OF_SERVICE, '2026-12-14'),
            scheduled(LegalDocumentKind.AGE_14_OR_ABOVE_NOTICE, '2026-12-14'),
            scheduled(LegalDocumentKind.PRIVACY_POLICY, '2026-12-21'),
          ]}
        />,
      );
      const region = band();
      expect(region).not.toBeNull();
      const lines = within(region as HTMLElement).getAllByRole('link');
      expect(lines).toHaveLength(2);
      const documents = [
        [landingCopy.footer.privacyLabel, '2026-12-21', '/privacy?version=2026-12-21'],
        [landingCopy.footer.termsLabel, '2026-12-14', '/terms?version=2026-12-14'],
      ] as const;
      for (const [index, [name, versionKey, href]] of documents.entries()) {
        expect(lines[index]).toHaveAccessibleName(
          `${revisionNoticeCopy.regionLabel} ${revisionNoticeCopy.line(formatLegalDate(versionKey), name)}`,
        );
        expect(lines[index]).toHaveAttribute('href', href);
      }
    });

    it('draws the landing without the band when there is no notice (D-LU17)', () => {
      for (const revisionNotices of [
        undefined,
        [],
        [scheduled(LegalDocumentKind.AGE_14_OR_ABOVE_NOTICE, '2026-12-14')],
      ]) {
        const { unmount } = render(<LandingScreen revisionNotices={revisionNotices} />);
        expect(band()).toBeNull();
        expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
        unmount();
      }
    });
  });
});
