/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: [
    "127.0.0.1",
    "localhost",
    ...(process.env.REPLIT_DEV_DOMAIN ? [process.env.REPLIT_DEV_DOMAIN] : []),
  ],
  poweredByHeader: false,
  // Die Startseite wird beim Build vorberechnet und lädt dabei viele ESPN-Daten.
  staticPageGenerationTimeout: 180,
  reactStrictMode: true,
};

export default nextConfig;
