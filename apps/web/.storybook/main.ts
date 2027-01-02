import babel from '@rolldown/plugin-babel';
import type { StorybookConfig } from '@storybook/nextjs-vite';
import { reactCompilerPreset } from '@vitejs/plugin-react';
// Storybook's main.ts loader maps a '.js' relative import to the '.ts' file. Without an extension it reads '.config' as
// the extension and the import does not resolve.
import { reactCompilerViteOptions } from '../react-compiler.config.js';

const config: StorybookConfig = {
  framework: {
    name: '@storybook/nextjs-vite',
    options: {},
  },
  stories: [
    '../src/main/tabs/home/**/*.stories.@(ts|tsx)',
    '../src/main/tabs/chat/**/*.stories.@(ts|tsx)',
    '../src/main/tabs/matching/**/*.stories.@(ts|tsx)',
    '../src/main/tabs/roommate-list/**/*.stories.@(ts|tsx)',
    // The parts only the pages under /main use.
    '../src/main/components/__stories__/*.stories.tsx',
    '../src/screens/**/*.stories.@(ts|tsx)',
    '../src/styles/tokens/**/*.stories.@(ts|tsx)',
    // Foundations docs pages (MDX with doc blocks) beside the token samples. Storybook indexes MDX
    // docs as *.mdx; a *.stories.mdx file fails the build.
    '../src/styles/tokens/**/*.mdx',
  ],
  addons: ['@storybook/addon-docs'],
  staticDirs: [],
  // The sidebar order. Storybook 11 reads it from storySorts here (a sort object per entry); the preview no
  // longer takes parameters.options.storySort.
  storySorts: [
    {
      order: [
        // Foundations (token docs, then the samples), then the parts features share, then the
        // Landing sections and parts in page order, then the exception pages (not found, a screen or the
        // service that could not load), the legal pages and the auth and account screens (each screen's
        // page, then the frames and parts; the auth mails after them), and at the very end the old pages.
        'Foundations',
        [
          'Overview',
          'Color',
          'Typography',
          'Spacing & Layout',
          'Motion',
          'Target & Focus',
          'Samples',
          ['Tokens', 'Palettes'],
        ],
        'UI',
        [
          'BrandLogo',
          'Buttons',
          'BackButton',
          'FormField',
          'TextAreaField',
          'Switch',
          'Callout',
          'ResultNote',
          'PasswordRules',
          'Tabs',
          'Feedback',
          'ListPane',
          'Dialogs',
          'ServicePage',
          'MemberShell',
          'Bears',
          'Panels',
          'Connection',
          'Legal document',
        ],
        'Landing',
        [
          'Page',
          'Sections',
          [
            'Header',
            'Hero',
            'Before',
            'Room',
            'Items',
            'Steps',
            'Season',
            'Notices',
            'Faq',
            'Closing',
            'Footer',
          ],
          'Components',
          [
            'Actions',
            'HeroAsk',
            'NoticeLines',
            'CommunityPost',
            'StatementFields',
            'StepScreens',
            'SeasonYear',
            'FaqAccordion',
          ],
        ],
        'Exception',
        ['Page', ['Not Found', 'Route Error', 'Service Error']],
        'Legal',
        ['Page', 'Versions'],
        'Auth',
        [
          'Page',
          ['Login', 'Find Email', 'Signup', 'Password Reset', 'Reconsent', 'Session Recovery'],
          'Components',
          ['Frames', 'Value', 'Choices', 'Select'],
          'Mail',
        ],
        'Account',
        [
          'Page',
          ['Arrival', 'Password Change', 'Devices', 'Delete'],
          'Components',
          ['Account Frame', 'Account Menu'],
        ],
        'Profile',
        ['Page', 'Components'],
        'Settings',
        [
          'Page',
          [
            'Hub',
            'Recovery Email',
            'About',
            'Licenses',
            'Me',
            'Profile',
            'Nickname',
            'College',
            'BirthYear',
          ],
        ],
        'TermProfile',
        ['Page', ['Registration']],
        'Support',
        ['Page', ['Home', 'Inquiries', 'InquiryForm', 'InquiryDetail']],
        'Notices',
        ['Page', ['List', 'Detail', 'OnPages']],
        'Notifications',
        ['Page', 'Window'],
        'Safety',
        [
          'Page',
          ['Records', 'ReportDetail', 'MeasureDetail', 'Blocks', 'Restricted', 'WithdrawalRequest'],
        ],
        '*',
        // Last: the pages under /main and the parts only they use, kept apart until those pages are made anew
        // (Owner 2026-12-31).
        'Old',
        ['Main', ['HomeTab', 'RoommateTab', 'MatchingTab', 'ChatTab'], 'Parts'],
      ],
    },
  ],
  // @storybook/nextjs-vite reads next.config.ts but does not apply its reactCompiler option, so stories add the same
  // compiler options and file scope (react-compiler.config.ts) as a Vite plugin and render the code the Next.js browser
  // build produces. The plugin goes first: both it and the framework SWC transform are `enforce: 'pre'`, and the
  // compiler has to see the source JSX (as in the Next.js build) to recognize components that call no Hook.
  viteFinal: (viteConfig) => ({
    ...viteConfig,
    plugins: [
      babel({ presets: [reactCompilerPreset(reactCompilerViteOptions)] }),
      ...(viteConfig.plugins ?? []),
    ],
  }),
};

export default config;
