const isProd = process.env.NODE_ENV === 'production';

// Next.js injects inline bootstrap scripts/styles, so script-src/style-src
// need 'unsafe-inline' without a nonce pipeline. Dev additionally needs
// 'unsafe-eval' for React Refresh / Turbopack HMR. The one outside frame is
// the live hatch: youtube-nocookie, added by our script only after it opens.
// No third-party script, font, image, or connect host.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isProd ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src https://www.youtube-nocookie.com",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  ...(isProd
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' }]
    : []),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // AGENTS.md is the house contract. Do not let `next dev` append to it.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  async headers() {
    // Private surfaces (dashboard + API) are never cached by browsers
    // or intermediaries; pages also verify the session server-side.
    const noStore = [{ key: 'Cache-Control', value: 'no-store' }];
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/dashboard', headers: noStore },
      { source: '/dashboard/:path*', headers: noStore },
      // Token-gated feed sets its own Cache-Control (private, 15s on 200).
      { source: '/api/((?!feed/v1$).*)', headers: noStore },
    ];
  },
};

export default nextConfig;
