const DEFAULT_SITE_ORIGIN = 'https://exam.any1.tech';

export function getSiteOrigin() {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || DEFAULT_SITE_ORIGIN).replace(/\/+$/, '');
}
