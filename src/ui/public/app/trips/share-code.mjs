/** A trip as a short code and link, so it can be passed on without a server. */
import { t } from '../core/i18n.mjs';

const toBase64Url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
const canDeflate = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
async function pipe(bytes, stream) {
  const writer = stream.writable.getWriter();
  writer.write(bytes);
  writer.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

/** The trip as a short text ("TRIP2:" = compressed, "TRIP-B:" = plain where the browser cannot compress). */
async function tripCode(trip) {
  const { progress, start, end, ...stored } = trip;
  // The long random ids would not compress and soon overflow a QR code; inside one trip a counter is enough.
  let count = 0;
  const short = (key, value) => (key === 'id' && typeof value === 'string' ? (++count).toString(36) : value);
  const bytes = new TextEncoder().encode(JSON.stringify({ daymile: 'trip', version: 1, trip: stored }, short));
  if (canDeflate) {
    try { return 'TRIP2:' + toBase64Url(await pipe(bytes, new CompressionStream('deflate-raw'))); } catch { /* fall through */ }
  }
  return 'TRIP-B:' + toBase64Url(bytes);
}

/** The JSON text inside a shared code or link (anywhere in `text`), or `text` itself when it holds no code. */
export async function textOfCode(text) {
  const match = /TRIP(2|-B):([A-Za-z0-9_-]+)/.exec(text);
  if (!match) return text;
  try {
    const bytes = fromBase64Url(match[2]);
    if (match[1] === '-B') return new TextDecoder().decode(bytes);
    if (!canDeflate) throw new Error('no deflate');
    return new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate-raw')));
  } catch {
    throw new Error(t('This link or code is damaged.', 'Dieser Link oder Code ist beschädigt.'));
  }
}

/** The link that opens Daymile and offers to add the trip (the plain code when Daymile is not opened from a web address). */
export async function shareLink(trip) {
  const code = await tripCode(trip);
  return /^https?:$/.test(location.protocol) ? location.origin + location.pathname + '#trip=' + code : code;
}
