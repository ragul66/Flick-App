/**
 * Web links inside messages: finding them in a text, and opening one in the phone's browser (or in
 * the app it belongs to, e.g. YouTube). Only http and https links; "www." ones open as https.
 */

import { Linking } from 'react-native';

import { appAlert } from './dialog';

// Up to the next space or quote. What ends the sentence rather than the link is cut off below.
const LINK = /\b(?:https?:\/\/|www\.)[^\s<>"“”]+/gi;

// "see https://flick.app/a." → the dot isn't part of the link; ")" only when it was opened inside it
function trimEnd(link) {
  let s = link;
  for (;;) {
    const last = s[s.length - 1];
    if (/[.,;:!?'’*…\]]/.test(last)) s = s.slice(0, -1);
    else if (last === ')' && s.split(')').length > s.split('(').length) s = s.slice(0, -1);
    else return s;
  }
}

/** Splits a text into [{ text, url? }], in order: parts with `url` are links. */
export function splitLinks(text) {
  const s = String(text ?? '');
  const parts = [];
  let from = 0;
  for (const m of s.matchAll(LINK)) {
    const link = trimEnd(m[0]);
    const address = link.replace(/^https?:\/\//i, '');
    if (!/[a-z0-9\u0080-\uffff]/i.test(address) || /^www\.?$/i.test(address)) continue; // "https://" alone
    if (m.index > from) parts.push({ text: s.slice(from, m.index) });
    const scheme = /^https?:/i.exec(link)?.[0].toLowerCase();
    parts.push({ text: link, url: scheme ? scheme + link.slice(scheme.length) : `https://${link}` });
    from = m.index + link.length;
  }
  if (from < s.length) parts.push({ text: s.slice(from) });
  return parts;
}

/** Opens a link from splitLinks. */
export async function openLink(url) {
  if (!/^https?:\/\//.test(String(url))) return;
  try {
    await Linking.openURL(url);
  } catch (_) {
    appAlert('Couldn’t open the link', 'No app on this phone can open it.');
  }
}
