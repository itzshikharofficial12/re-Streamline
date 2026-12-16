/** Small, dependency-free user-agent summary for the sessions list ("Chrome on macOS"). */
export function describeUserAgent(ua: string | null | undefined): {
  browser: string;
  os: string;
  device: 'desktop' | 'mobile' | 'tablet';
} {
  const s = ua ?? '';
  const browser = /Edg\//.test(s)
    ? 'Edge'
    : /OPR\/|Opera/.test(s)
      ? 'Opera'
      : /Brave/.test(s)
        ? 'Brave'
        : /Firefox\//.test(s)
          ? 'Firefox'
          : /Chrome\//.test(s)
            ? 'Chrome'
            : /Safari\//.test(s)
              ? 'Safari'
              : /curl|node|supertest|axios/i.test(s)
                ? 'App or script'
                : 'Unknown browser';
  const os = /iPhone|iPad|iPod/.test(s)
    ? 'iOS'
    : /Android/.test(s)
      ? 'Android'
      : /Windows/.test(s)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(s)
          ? 'macOS'
          : /CrOS/.test(s)
            ? 'ChromeOS'
            : /Linux/.test(s)
              ? 'Linux'
              : 'Unknown OS';
  const device = /iPad|Tablet/.test(s)
    ? 'tablet'
    : /Mobi|iPhone|Android/.test(s)
      ? 'mobile'
      : 'desktop';
  return { browser, os, device };
}

/** "203.0.113.42" -> "203.0.113.x"; IPv6 keeps the first 3 groups. */
export function maskIp(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const v4 = ip.replace(/^::ffff:/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) return v4.replace(/\.\d+$/, '.x');
  if (v4 === '::1') return 'localhost';
  const parts = v4.split(':');
  return parts.length > 3 ? `${parts.slice(0, 3).join(':')}:…` : v4;
}
