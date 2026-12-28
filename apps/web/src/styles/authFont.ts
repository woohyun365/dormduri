// The auth font role (font-auth in tokens/semantic.tokens.json): Pretendard Variable, self-hosted from
// fonts/pretendard (SIL OFL 1.1, fonts/pretendard/LICENSE.txt; pretendard 1.3.9 from npm). In product code only
// the auth, account, settings, member, help center, notice and legal document route layouts import this module, so the
// landing and 404 pages never request a Pretendard file (styles/authFont.imports.test.ts). The dynamic-subset stylesheet splits the
// font by unicode-range, so a page fetches only the slices its text uses.
import './fonts/pretendard/pretendardvariable-dynamic-subset.css';
