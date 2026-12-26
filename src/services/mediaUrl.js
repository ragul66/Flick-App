/**
 * Addresses of uploaded photos.
 *
 * A message keeps the full address its photo had when it was sent, and Flick's server has moved
 * since. Older photos therefore point at an address that no longer answers, although the photo
 * itself moved along: they stayed blank for ever. When BASE_URL changes again, add the address it
 * had to OLD_SERVERS (and to GONE_SERVERS once it's switched off).
 */
import { BASE_URL } from './api';

const GONE_SERVERS = ['https://pocket-backend-production-e8ee10fd.up.railway.app']; // 7 to 22 Dec 2026
const OLD_SERVERS = [...GONE_SERVERS, 'https://pocket-backend-production-0fa43272.up.railway.app']; // until 7 Dec 2026

const moveFrom = (servers, url) => {
  const old = servers.find((s) => url.startsWith(`${s}/uploads/`));
  return old ? `${BASE_URL}${url.slice(old.length)}` : url;
};

/** The same file on today's server, for an address on a server that's gone. Others stay as they are. */
export const liveMediaUrl = (url) => moveFrom(GONE_SERVERS, url);

const isGone = (url) => GONE_SERVERS.some((s) => url.startsWith(`${s}/`));

/**
 * Where to get a photo, best first: today's server, then the address it was sent with (if that
 * server still answers). `thumb`: the small preview, for grids. Photos on the phone, and servers
 * that don't know previews yet, simply give the photo itself.
 */
export function photoSources(url, { thumb = false } = {}) {
  if (!url) return [];
  const here = moveFrom(OLD_SERVERS, String(url));
  const stored = here.startsWith(`${BASE_URL}/uploads/images/`);
  const list = [thumb && stored && !here.includes('?') ? `${here}?thumb=1` : here];
  if (here !== url && !isGone(url)) list.push(url);
  return list;
}
