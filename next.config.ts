import type { NextConfig } from 'next';
const config: NextConfig = {
  distDir: process.env.ONYX_DIST_DIR || '.next',
  turbopack: { root: process.cwd() },
  serverExternalPackages: ['pg', 'pdfkit', 'sharp'],
  outputFileTracingExcludes: { '*': ['.local/**', '.env*', 'tests/**'] },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          },
          ...(process.env.COOKIE_SECURE === 'true'
            ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]
            : []),
        ],
      },
    ];
  },
};
export default config;
