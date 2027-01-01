import type { Metadata } from 'next';
import { createRootMetadata } from './metadata';
import { Toaster } from 'sonner';
import { ConnectionWatch } from '@/connection/ConnectionWatch';
import { DoneWatch } from '@/done/DoneWatch';
import { NotificationFeedProvider } from '@/notifications/NotificationFeedProvider';
import { EntryWatch } from '@/observability/entry/EntryWatch';
import { WebVitalsReporter } from '@/observability/web-vitals/WebVitalsReporter';
import { fontVariablesClassName, preloadLatinFont } from '@/styles/fonts';
import { geistVariablesClassName } from '@/styles/geistFonts';
import './globals.css';
import '../styles/knu.css';

export const metadata: Metadata = createRootMetadata();

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  preloadLatinFont();
  return (
    // The attribute has Next.js open a page at its top at once, past the smooth scroll of globals.css.
    <html lang="ko" data-scroll-behavior="smooth" className={fontVariablesClassName}>
      <body className={`${geistVariablesClassName} antialiased`}>
        <NotificationFeedProvider>{children}</NotificationFeedProvider>
        <ConnectionWatch />
        <DoneWatch />
        <EntryWatch />
        <Toaster position="top-center" richColors closeButton duration={3000} />
        {process.env.NODE_ENV !== 'production' ? <WebVitalsReporter /> : null}
      </body>
    </html>
  );
}
