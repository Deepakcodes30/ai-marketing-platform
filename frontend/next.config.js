const { buildSecurityHeaders } = require('./security-headers');

const isDev = process.env.NODE_ENV !== 'production';

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false, // don't advertise the framework
  // Optional same-origin proxy for the API. Set API_PROXY_TARGET (for example https://your-service.up.railway.app) and NEXT_PUBLIC_API_URL=/api/v1, and the browser talks only
  // to this site; Next forwards /api/v1/* to the backend. That keeps the login cookie first-party when the app and the API are on unrelated domains (a test deployment with no
  // custom domain). Unset (the default), nothing is proxied. Read at build time. Vercel gives a proxied request 120 seconds to start answering.
  async rewrites() {
    const target = (process.env.API_PROXY_TARGET || '').trim().replace(/\/+$/, '');
    if (!target) return [];
    if (!/^https?:\/\//.test(target)) throw new Error('API_PROXY_TARGET must start with http:// or https:// (for example https://your-service.up.railway.app).');
    return [{ source: '/api/v1/:path*', destination: `${target}/api/v1/:path*` }];
  },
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
