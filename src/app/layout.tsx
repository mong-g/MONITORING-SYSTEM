import type { Metadata } from 'next';
import './globals.css';
import './roster.css';
import './glass.css';
import './schedule-print.css';
export const metadata: Metadata = {
  title: 'ONYX StaffConnect',
  description: 'One System. Every Schedule. Instant Availability.',
  icons: {
    icon: { url: '/branding/onyx-logo.png', type: 'image/png' },
    apple: '/branding/onyx-logo.png',
  },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
