import { getImageProps } from 'next/image';
import { findEmailCopy } from '../model/findEmailCopy';
import letter from './art/letter.webp';

// A letter coming out of its envelope (Owner 2026-12-29 "나. 편지"), made for this service with the image generation of
// the Codex CLI on 2026-12-29 after the look of the notification pictures (../../notifications/README.md): the white
// ground of the PNG original taken away, then a webp 960 wide. Only the email finding draws it, and it is small, so it
// goes out as it is.
const letterPicture = () =>
  getImageProps({ src: letter, alt: '', width: 960, height: 594, unoptimized: true }).props;

/** Longer than this, the address takes a smaller size and may break before its @. */
const ONE_LINE = 24;

/** Fetches the letter ahead, so it is drawn with the words on it, not a frame after them (fe.ds.picture-with-words). */
export function fetchLetter() {
  new Image().src = letterPicture().src;
}

// The login address written on the letter as text, so it can be selected, copied and read out. The paper is the same in
// both palettes, so the words on it are too; it is also drawn as a plain face under the picture, for a picture that does
// not come. Where the words are set very large the letter is that face alone and grows with them.
export function LoginEmailLetter({ loginEmail }: { loginEmail: string }) {
  const at = loginEmail.lastIndexOf('@');
  const size =
    loginEmail.length > ONE_LINE ? 'text-body md:text-title-3' : 'text-title-3 md:text-title-2';
  return (
    <div className="relative w-full max-w-81 depth-letter md:max-w-100">
      <div
        aria-hidden="true"
        className="absolute inset-x-2/25 top-3/50 h-23/50 rounded-panel bg-letter-paper large-text:hidden"
      />
      {/* eslint-disable-next-line @next/next/no-img-element -- a small file, sent as it is. */}
      <img
        {...letterPicture()}
        alt=""
        decoding="sync"
        fetchPriority="high"
        className="relative h-auto w-full large-text:hidden"
      />
      <div className="absolute inset-x-2/25 top-3/50 flex h-23/50 flex-col items-center justify-center gap-0.5 text-center text-fg-on-letter large-text:static large-text:h-auto large-text:rounded-panel large-text:bg-letter-paper large-text:p-4">
        <p className="text-label font-medium text-fg-on-letter-muted md:text-body-sm">
          {findEmailCopy.found.label}
        </p>
        <p className={`${size} max-w-full font-extrabold tracking-tight wrap-anywhere`}>
          {loginEmail.slice(0, at)}
          <wbr />
          {loginEmail.slice(at)}
        </p>
      </div>
    </div>
  );
}
