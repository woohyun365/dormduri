import type { Decorator } from '@storybook/nextjs-vite';
import '@/styles/authFont';
import { authRootProps, type AuthPalette } from '../form';

// The auth and account frames' root for a shared part's story: the part has no feature frame to borrow, so
// the decorator gives the same palette, color scheme and auth font (src/screens/README.md Storybook).
export function inAuthRoot(palette: Exclude<AuthPalette, 'auto'>): Decorator {
  const { className, ...root } = authRootProps(palette);
  function AuthRootDecorator(Story: Parameters<Decorator>[0]) {
    return (
      <div {...root} className={`${className} p-gutter`}>
        <Story />
      </div>
    );
  }
  return AuthRootDecorator;
}
