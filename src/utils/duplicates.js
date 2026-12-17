export function canonicalUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
    }
    url.searchParams.sort();
    return url.host.replace(/^www\./,'') + url.pathname.replace(/\/+$/, '') + url.search + url.hash;
  } catch { return value.trim(); }
}
