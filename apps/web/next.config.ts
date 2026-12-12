import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: [
    '@fpa/engine',
    '@fpa/semantic',
    '@fpa/db',
    '@fpa/narrative',
    '@fpa/audit',
    '@fpa/auth',
  ],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};
export default config;
