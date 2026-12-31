import type { Metadata } from 'next';
import { createRootMetadata } from './metadata';
import { Geist, Geist_Mono } from 'next/font/google';
import { Toaster } from 'sonner';
import { ConnectionWatch } from '@/connection/ConnectionWatch';
import { DoneWatch } from '@/done/DoneWatch';
import { NotificationFeedProvider } from '@/notifications/NotificationFeedProvider';
import { EntryWatch } from '@/observability/entry/EntryWatch';
import { WebVitalsReporter } from '@/observability/web-vitals/WebVitalsReporter';
import { fontVariablesClassName } from '@/styles/fonts';
import './globals.css';
import '../styles/knu.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = createRootMetadata();

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The attribute has Next.js open a page at its top at once, past the smooth scroll of globals.css.
    <html lang="ko" data-scroll-behavior="smooth" className={fontVariablesClassName}>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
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
