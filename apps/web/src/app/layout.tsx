import type { Metadata } from 'next';
import { createRootMetadata } from './metadata';
import { Geist, Geist_Mono } from 'next/font/google';
import { Toaster } from 'sonner';
import { ConnectionWatch } from '@/connection/ConnectionWatch';
import { NotificationFeedProvider } from '@/notifications/NotificationFeedProvider';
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
    <html lang="ko" className={fontVariablesClassName}>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <NotificationFeedProvider>{children}</NotificationFeedProvider>
        <ConnectionWatch />
        <Toaster position="top-center" richColors closeButton duration={3000} />
        {process.env.NODE_ENV !== 'production' ? <WebVitalsReporter /> : null}
      </body>
    </html>
  );
}
