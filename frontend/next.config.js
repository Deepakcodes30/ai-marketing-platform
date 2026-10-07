const { buildSecurityHeaders } = require('./security-headers');

const isDev = process.env.NODE_ENV !== 'production';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false, // don't advertise the framework
  async headers() {
    return [
      {
        source: '/:path*',
        headers: buildSecurityHeaders({
          isDev,
          apiUrl: process.env.NEXT_PUBLIC_API_URL,
          // Extra https origins allowed to serve images/videos (a CDN in front of storage), comma separated.
          mediaOrigins: (process.env.NEXT_PUBLIC_MEDIA_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean),
        }),
      },
    ];
  },
};

module.exports = nextConfig;
