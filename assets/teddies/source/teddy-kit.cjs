// The Flick teddies: how one teddy is drawn (body, face, arms, costumes) and the props they hold.
// Plain SVG strings, no fonts. The pictures themselves are in teddy-source.cjs.
//
// A teddy's own units: (0,0) is the middle of the head, the head is 108 wide, the feet end at y = 114.

const INK = '#4A2B29'; // outline
const RED = '#E11D48'; // every heart is this one red
const FURS = {
  honey: { fur: '#D2965A', shade: '#B97B3D', belly: '#F0CB95', muzzle: '#F7DDB3', ear: '#EFA98F', pad: '#8F5A30' },
  cream: { fur: '#FFF6EA', shade: '#EFDCC6', belly: '#FFFFFF', muzzle: '#FFFFFF', ear: '#F8B4BD', pad: '#F3A3AE' },
};
const n = (v) => Math.round(v * 100) / 100;

/* ------------------------------ helpers ------------------------------ */

const g = (body, x = 0, y = 0, s = 1, r = 0, extra = '') =>
  `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(r)}) scale(${typeof s === 'number' ? n(s) : s})" ${extra}>${body}</g>`;
const P = (d, fill = 'none', sw = 3.6, stroke = INK, extra = '') =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const E = (cx, cy, rx, ry, fill, sw = 3.6, stroke = INK, extra = '') =>
  `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="${fill}" ${sw ? `stroke="${stroke}" stroke-width="${sw}"` : ''} ${extra}/>`;
const C = (cx, cy, r, fill, sw = 3.6, stroke = INK, extra = '') => E(cx, cy, r, r, fill, sw, stroke, extra);
const Rr = (x, y, w, h, r, fill, sw = 3.6, stroke = INK, extra = '') =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${r}" fill="${fill}" ${sw ? `stroke="${stroke}" stroke-width="${sw}"` : ''} stroke-linejoin="round" ${extra}/>`;

/* ------------------------------- props ------------------------------- */

// A heart with Cupid's arrow through it
const arrowHeart = (x, y, s = 1, r = 0) =>
  g(P('M-30 14 L30 -14', 'none', 7.6) + heart(0, 2, 1.7, 0, 3.2) + P('M-30 14 L-15 7 M15 -7 L30 -14', 'none', 7.6) + P('M-30 14 L-15 7 M15 -7 L28 -13', 'none', 3, '#FFC93C') +
    P('M36 -17 L23 -19 L28 -7Z', '#FFC93C', 2.8) + P('M-28 13 L-38 11 M-28 13 L-32 22 M-23 11 L-33 8 M-23 11 L-27 20', 'none', 3), x, y, s, r);
const HEART = 'M0 9 C-3 6 -13 0 -13 -7 C-13 -13 -5 -15 0 -8 C5 -15 13 -13 13 -7 C13 0 3 6 0 9Z';
const heart = (x, y, s = 1, r = 0, sw = 2.6) =>
  g(P(HEART, RED, sw / s) + `<path d="M-8.5 -7 C-8.5 -9.5 -6.5 -10.5 -5 -10" stroke="#FFFFFF" stroke-opacity=".75" stroke-width="2.2" fill="none" stroke-linecap="round"/>`, x, y, s, r);
const sparkle = (x, y, s = 1, fill = '#FFC93C') =>
  g(P('M0 -11 Q1.8 -1.8 11 0 Q1.8 1.8 0 11 Q-1.8 1.8 -11 0 Q-1.8 -1.8 0 -11Z', fill, 2 / s), x, y, s);
const star = (x, y, s = 1, r = 0, fill = '#FFC93C') =>
  g(P('M0 -12 L3.6 -4.2 L12 -3.4 L5.6 2.4 L7.4 10.8 L0 6.4 L-7.4 10.8 L-5.6 2.4 L-12 -3.4 L-3.6 -4.2Z', fill, 2.4 / s), x, y, s, r);
const tear = (x, y, s = 1, r = 0) => g(P('M0 -8 C4 -2 6 1 6 4.5 A6 6 0 0 1 -6 4.5 C-6 1 -4 -2 0 -8Z', '#7CCBF5', 2.2 / s), x, y, s, r);
const letterStroke = (d, x, y, s, r, color, w = 5.4) =>
  g(P(d, 'none', w + 5, INK) + P(d, 'none', w, color), x, y, s, r);
const qmark = (x, y, s = 1, r = 0, color = '#7C3AED') => letterStroke('M-7 -8 C-7 -18 9 -18 8 -7 C7 0 0 0 0 7 M0 16 L0 16.1', x, y, s, r, color);
const emark = (x, y, s = 1, r = 0, color = RED) => letterStroke('M0 -15 L0 5 M0 15 L0 15.1', x, y, s, r, color);
const zed = (x, y, s = 1, r = 0, color = '#6366F1') => letterStroke('M-7 -7 L7 -7 L-7 7 L7 7', x, y, s, r, color, 4.6);
const check = (x, y, s = 1) => g(C(0, 0, 17, '#22B573', 3.4) + P('M-8 1 L-2 7 L9 -6', 'none', 5, '#FFFFFF'), x, y, s);
const cross = (x, y, s = 1) => g(C(0, 0, 17, RED, 3.4) + P('M-7 -7 L7 7 M7 -7 L-7 7', 'none', 5, '#FFFFFF'), x, y, s);
const note = (x, y, s = 1, r = 0, color = '#10B981') =>
  g(P('M-4 9 L-4 -10 L10 -13 L10 5', 'none', 4) + E(-8, 9, 5.5, 4.4, color, 2.6) + E(6, 6, 5.5, 4.4, color, 2.6), x, y, s, r);
const anger = (x, y, s = 1) => {
  const d = 'M-10 -4 Q-4 -4 -4 -10 M4 -10 Q4 -4 10 -4 M10 4 Q4 4 4 10 M-4 10 Q-4 4 -10 4';
  return g(P(d, 'none', 7.5) + P(d, 'none', 4, RED), x, y, s);
};
const puff = (x, y, s = 1, r = 0, fill = '#FFFFFF') =>
  g(P('M-12 6 A7 7 0 0 1 -10 -6 A8 8 0 0 1 5 -9 A7 7 0 0 1 13 0 A6 6 0 0 1 8 8 L-8 8 A6 6 0 0 1 -12 6Z', fill, 2.8 / s), x, y, s, r);
const cloud = (x, y, s = 1, fill = '#C9D6EA') =>
  g(P('M-26 12 A13 13 0 0 1 -23 -10 A17 17 0 0 1 8 -16 A15 15 0 0 1 27 -2 A11 11 0 0 1 22 14 L-22 14Z', fill, 3.4 / s), x, y, s);
const lines = (list, color = INK, w = 3.6) => P(list.map(([a, b, c, d]) => `M${a} ${b} L${c} ${d}`).join(' '), 'none', w, color);
const rays = (cx, cy, r1, r2, count, from = 0, to = 360, color = '#FFB627', w = 5) =>
  P(Array.from({ length: count }, (_, i) => {
    const a = ((from + ((to - from) * i) / (to - from === 360 ? count : count - 1)) * Math.PI) / 180;
    return `M${n(cx + Math.cos(a) * r1)} ${n(cy + Math.sin(a) * r1)} L${n(cx + Math.cos(a) * r2)} ${n(cy + Math.sin(a) * r2)}`;
  }).join(' '), 'none', w, color);
const CONFETTI = ['#FFC93C', '#22B573', '#3BA7F0', '#A66BF0', '#FF7A3D'];
const confetti = (list) =>
  list.map(([x, y, r = 0], i) => (i % 3 === 2 ? C(x, y, 4.6, CONFETTI[i % 5], 2) : g(Rr(-3.6, -6, 7.2, 12, 2, CONFETTI[i % 5], 2), x, y, 1, r))).join('');
const snow = (x, y, s = 1) => {
  const d = 'M0 -10 L0 10 M-8.7 -5 L8.7 5 M-8.7 5 L8.7 -5 M-3 -8 L0 -5 L3 -8 M-3 8 L0 5 L3 8';
  return g(P(d, 'none', 6, '#3E7FB1') + P(d, 'none', 2.8, '#DDF3FF'), x, y, s);
};
const flame = (x, y, s = 1, r = 0) =>
  g(P('M0 22 C-15 22 -20 10 -15 -2 C-13 3 -10 5 -8 4 C-12 -10 -3 -20 3 -26 C3 -16 17 -10 17 6 C17 16 10 22 0 22Z', '#FF7A3D', 3.2 / s) +
    `<path d="M1 19 C-7 19 -9 12 -6 6 C-4 9 -2 9 -1 8 C-2 2 2 -3 4 -6 C5 0 10 4 10 10 C10 16 6 19 1 19Z" fill="#FFD23F"/>`, x, y, s, r);
const bubble = (x, y, w, h, inner, tail = [], fill = '#FFFFFF') =>
  tail.map(([tx, ty, tr]) => C(tx, ty, tr, fill, 3)).join('') +
  g(P(`M${-w * 0.36} ${h * 0.42} A${w * 0.17} ${h * 0.24} 0 0 1 ${-w * 0.42} ${-h * 0.06} A${w * 0.2} ${h * 0.27} 0 0 1 ${-w * 0.12} ${-h * 0.4} A${w * 0.2} ${h * 0.25} 0 0 1 ${w * 0.27} ${-h * 0.32} A${w * 0.18} ${h * 0.26} 0 0 1 ${w * 0.43} ${h * 0.12} A${w * 0.16} ${h * 0.2} 0 0 1 ${w * 0.3} ${h * 0.42}Z`, fill, 3.2) + inner, x, y);
const speech = (x, y, w, h, inner, tailX = 0, dir = 1, fill = '#FFFFFF') =>
  g(P(`M${-w / 2 + 12} ${-h / 2} H${w / 2 - 12} Q${w / 2} ${-h / 2} ${w / 2} ${-h / 2 + 12} V${h / 2 - 12} Q${w / 2} ${h / 2} ${w / 2 - 12} ${h / 2} H${tailX + 7} L${tailX + 9 * dir} ${h / 2 + 12} L${tailX - 7} ${h / 2} H${-w / 2 + 12} Q${-w / 2} ${h / 2} ${-w / 2} ${h / 2 - 12} V${-h / 2 + 12} Q${-w / 2} ${-h / 2} ${-w / 2 + 12} ${-h / 2}Z`, fill, 3.2) + inner, x, y);
const dots3 = (color = '#6F6572') => [-11, 0, 11].map((x) => C(x, 0, 3.6, color, 0)).join('');

const rose = (x, y, s = 1, r = 0) =>
  g(P('M0 6 C2 20 -1 32 0 44', 'none', 7.5) + P('M0 6 C2 20 -1 32 0 44', 'none', 3.6, '#2E9E5B') +
    P('M1 26 C8 16 18 18 19 20 C15 28 7 30 1 28Z', '#3DBB70', 2.6) +
    P('M-14 -4 C-16 -18 -6 -20 0 -20 C6 -20 16 -18 14 -4 C13 6 6 10 0 10 C-6 10 -13 6 -14 -4Z', RED, 3) +
    P('M-7 -12 C-2 -18 7 -15 6 -8 C5 -2 -4 -2 -4 -7 M-14 -5 C-8 4 8 4 14 -5', 'none', 2.4, '#8E0F2D'), x, y, s, r);
const envelope = (x, y, s = 1, r = 0) =>
  g(Rr(-27, -19, 54, 38, 5, '#FFF3F6', 3.4) + P('M-26 -16 L0 6 L26 -16', 'none', 3.2) + heart(0, 4, 0.8, 0, 2.2), x, y, s, r);
const ringBox = (x, y, s = 1) =>
  g(P('M-15 -2 L-12 -20 H12 L15 -2Z', '#7A1330', 3.2) + Rr(-16, -2, 32, 17, 4, '#B01A40', 3.2) +
    C(0, -5, 7.5, 'none', 5.5) + C(0, -5, 7.5, 'none', 2.8, '#FFC93C') + P('M-6 -18 L0 -11 L6 -18 L3 -22 L-3 -22Z', '#BDEBFF', 2.2), x, y, s);
const popcorn = (x, y, s = 1) =>
  g([[-14, -16], [-5, -21], [6, -20], [15, -15], [0, -13], [9, -11], [-9, -11]].map(([a, b]) => C(a, b, 7, '#FFF1C2', 2.4)).join('') +
    P('M-20 -11 H20 L15 24 H-15Z', '#FFFFFF', 3.4) + `<path d="M-13 -9 L-10 22 H-4 L-5 -9Z M3 -9 L3 22 H9 L12 -9Z" fill="${RED}"/>` + P('M-20 -11 H20 L15 24 H-15Z', 'none', 3.4), x, y, s);
const phone = (x, y, s = 1, r = 0, inner = '') =>
  g(Rr(-12, -20, 24, 40, 5, '#3A3140', 3) + Rr(-8.5, -15, 17, 28, 2, '#BFE8FF', 0) + inner, x, y, s, r);
const handset = (x, y, s = 1, r = 0) =>
  g(P('M8 -34 L-7 -30 C-21 -14 -21 14 -7 30 L8 34 L12 18 L1 14 C-5 6 -5 -6 1 -14 L12 -18Z', '#0EA5E9', 3.4), x, y, s, r);
const cake = (x, y, s = 1) =>
  g(Rr(-3.5, -40, 7, 17, 2, '#FFC93C', 2.6) + g(flame(0, 0, 0.42), 0, -50) +
    Rr(-30, -4, 60, 26, 5, '#F8D39B', 3.4) + P('M-30 2 V-14 Q-30 -23 -21 -23 H21 Q30 -23 30 -14 V2 Q25 10 20 2 Q15 -4 10 2 Q5 12 0 3 Q-5 -4 -10 2 Q-16 11 -20 2 Q-25 -3 -30 2Z', '#FF9FB6', 3.2) +
    P('M-40 23 H40', 'none', 6.5) + P('M-40 23 H40', 'none', 3, '#FFFFFF'), x, y, s);
const pizza = (x, y, s = 1, r = 0) =>
  g(P('M-20 -15 L20 -15 L0 26Z', '#FFD25E', 3.4) + P('M-23 -16 Q0 -28 23 -16 Q22 -9 17 -10 Q0 -17 -17 -10 Q-22 -9 -23 -16Z', '#D98A3D', 3.2) +
    C(-5, -4, 4.4, RED, 1.8) + C(6, 0, 4, RED, 1.8) + C(0, 11, 3.4, RED, 1.8), x, y, s, r);
const trophy = (x, y, s = 1) =>
  g(P('M-15 -16 C-30 -18 -28 4 -12 3 M15 -16 C30 -18 28 4 12 3', 'none', 8) + P('M-15 -16 C-30 -18 -28 4 -12 3 M15 -16 C30 -18 28 4 12 3', 'none', 3.6, '#FFC93C') +
    P('M-17 -21 H17 C17 0 10 9 0 10 C-10 9 -17 0 -17 -21Z', '#FFC93C', 3.4) + P('M-4 10 H4 V19 H-4Z', '#F0A92B', 3) + Rr(-13, 18, 26, 8, 3, '#8F5A30', 3) + star(0, -8, 0.6, 0, '#FFFFFF'), x, y, s);
const gift = (x, y, s = 1) =>
  g(Rr(-22, -10, 44, 34, 4, '#3BA7F0', 3.4) + Rr(-26, -18, 52, 13, 4, '#62BDF8', 3.4) + `<rect x="-5" y="-16" width="10" height="38" fill="${RED}"/>` + P('M-5 -18 V24 M5 -18 V24', 'none', 2.4) +
    P('M0 -19 C-10 -36 -24 -30 -18 -20 C-16 -17 -6 -18 0 -19 C10 -36 24 -30 18 -20 C16 -17 6 -18 0 -19Z', RED, 3), x, y, s);
const moon = (x, y, s = 1, r = 0) => g(P('M12 -30 A32 32 0 1 0 28 18 A27 27 0 0 1 12 -30Z', '#FFD868', 3.6 / s), x, y, s, r);
const sun = (x, y, s = 1) => g(rays(0, 0, 31, 40, 12, 0, 360, '#FF9F1C', 6) + C(0, 0, 25, '#FFD23F', 3.4), x, y, s);
const mug = (x, y, s = 1, color = '#FF9FB6', inner = '') =>
  g(P('M12 -6 C24 -8 24 12 11 10', 'none', 7.5) + P('M12 -6 C24 -8 24 12 11 10', 'none', 3, color) + Rr(-14, -13, 28, 28, 6, color, 3.4) + heart(0, 2, 0.55, 0, 1.6) + inner, x, y, s);
const steam = (x, y, s = 1, color = '#A9B4C6') => g(P('M-6 8 C-11 2 -1 -2 -6 -9 M6 8 C1 2 11 -2 6 -9', 'none', 3.6, color), x, y, s);
const glass = (x, y, s = 1, r = 0) =>
  g(P('M0 4 V22 M-9 23 H9', 'none', 4) + P('M-10 -24 H10 C12 -6 8 5 0 5 C-8 5 -12 -6 -10 -24Z', '#EAF7FF', 3) + `<path d="M-9.4 -13 H9.4 C9 -2 6 3 0 3 C-6 3 -9 -2 -9.4 -13Z" fill="#FFD868"/>` + C(-2, -7, 1.6, '#FFFFFF', 0) + C(3, -4, 1.4, '#FFFFFF', 0), x, y, s, r);
const magnifier = (x, y, s = 1, r = 0) =>
  g(P('M0 14 V36', 'none', 10) + P('M0 16 V35', 'none', 5, '#8F5A30') + C(0, -2, 16, '#DDF3FF', 4.4) + P('M-8 -6 A9 9 0 0 1 0 -11', 'none', 3, '#FFFFFF'), x, y, s, r);
const sack = (x, y, s = 1, r = 0) =>
  g(P('M-6 -18 L-12 -28 Q0 -22 12 -28 L6 -18Z', '#B98A55', 3) + P('M-6 -18 C-28 -6 -28 26 -12 27 H12 C28 26 28 -6 6 -18Z', '#D3A56C', 3.4) + P('M-8 -17 H8', 'none', 4, '#8F5A30') + heart(0, 8, 1), x, y, s, r);
const lock = (x, y, s = 1) =>
  g(P('M-9 -4 V-13 A9 9 0 0 1 9 -13 V-4', 'none', 8.5) + P('M-9 -4 V-13 A9 9 0 0 1 9 -13 V-4', 'none', 3.6, '#C9D1DE') +
    P('M0 22 C-6 16 -22 8 -22 -2 C-22 -11 -9 -13 0 -4 C9 -13 22 -11 22 -2 C22 8 6 16 0 22Z', RED, 3.2) + C(0, 4, 3.2, '#FFFFFF', 0) + Rr(-1.4, 5, 2.8, 7, 1, '#FFFFFF', 0), x, y, s);
const house = (x, y, s = 1) =>
  g(Rr(-60, -20, 120, 84, 4, '#FFE7C7', 4) + P('M-76 -16 L0 -76 L76 -16Z', RED, 4.4) + Rr(34, -72, 16, 28, 2, '#D98A3D', 3.6) + P('M-76 -16 L0 -76 L76 -16Z', RED, 4.4) + heart(0, -36, 1.1, 0).replace(new RegExp(RED, 'g'), '#FFFFFF'), x, y, s);
const hourglass = (x, y, s = 1, r = 0) =>
  g(P('M-13 -20 C-13 -6 -3 -4 -3 0 C-3 4 -13 6 -13 20 H13 C13 6 3 4 3 0 C3 -4 13 -6 13 -20Z', '#EAF7FF', 3) + `<path d="M-9 -11 H9 C7 -5 1 -3 0 0 C-1 -3 -7 -5 -9 -11Z M-10.5 18.5 C-10 10 -3 9 0 8 C3 9 10 10 10.5 18.5Z" fill="#FFB627"/>` + P('M-17 -21 H17 M-17 21 H17', 'none', 6.5) + P('M-17 -21 H17 M-17 21 H17', 'none', 2.8, '#D98A3D'), x, y, s, r);
const laptop = (x, y, s = 1) => g(Rr(-32, -28, 64, 42, 5, '#C9D1DE', 3.6) + heart(0, -8, 0.9) + Rr(-40, 13, 80, 9, 4, '#E6EBF3', 3.4), x, y, s);
const popper = (x, y, s = 1, r = 0) =>
  g(P('M-12 -14 L12 -14 L0 24Z', '#FFC93C', 3.4) + P('M-8 -3 L7 0 M-5 8 L4 11', 'none', 3.4, RED) + E(0, -14, 12, 4.6, '#FFE9A8', 3), x, y, s, r);
const butterfly = (x, y, s = 1, r = 0, fill = '#5B9DF5') =>
  g(P('M0 0 C-6 -16 -22 -14 -17 -2 C-24 8 -8 13 0 2 C8 13 24 8 17 -2 C22 -14 6 -16 0 0Z', fill, 2.6) + P('M0 -5 V8', 'none', 3.4) + P('M0 -6 L-4 -13 M0 -6 L4 -13', 'none', 1.8), x, y, s, r);
const siren = (x, y, s = 1) =>
  g(rays(0, -4, 26, 37, 5, 200, 340, '#FF5A5F', 5) + P('M-16 8 V-4 A16 16 0 0 1 16 -4 V8Z', '#FF4D5E', 3.4) + P('M-8 -4 A8 8 0 0 1 -1 -12', 'none', 3, '#FFFFFF') + Rr(-22, 8, 44, 10, 4, '#3A4A63', 3.2), x, y, s);
const thermometer = (x, y, s = 1, r = 0) =>
  g(Rr(-4, -30, 8, 32, 4, '#FFFFFF', 2.8) + C(0, 5, 6, RED, 2.8) + P('M0 2 V-14', 'none', 2.8, RED), x, y, s, r);
const fork = (x, y, s = 1, r = 0) => g(P('M0 26 V0 M-7 -20 V-8 Q-7 0 0 0 Q7 0 7 -8 V-20 M0 -20 V0', 'none', 6.6) + P('M0 26 V0 M-7 -20 V-8 Q-7 0 0 0 Q7 0 7 -8 V-20 M0 -20 V0', 'none', 2.8, '#DCE3EE'), x, y, s, r);
const spoon = (x, y, s = 1, r = 0) => g(P('M0 26 V-2', 'none', 6.6) + P('M0 26 V-2', 'none', 2.8, '#DCE3EE') + E(0, -11, 8, 11, '#DCE3EE', 3), x, y, s, r);
const wand = (x, y, s = 1, r = 0) => g(P('M0 26 V-4', 'none', 7) + P('M0 26 V-4', 'none', 3, '#A66BF0') + star(0, -14, 1.1), x, y, s, r);
const fan = (x, y, s = 1, r = 0) => g(P('M0 6 V26', 'none', 7) + P('M0 6 V25', 'none', 3, '#8F5A30') + C(0, -9, 17, '#9BE3F0', 3.2) + heart(0, -7, 0.8, 0, 2), x, y, s, r);
const suitcase = (x, y, s = 1) => g(P('M-8 -17 V-25 H8 V-17', 'none', 7) + P('M-8 -17 V-25 H8 V-17', 'none', 2.6, '#C9D1DE') + Rr(-23, -17, 46, 36, 6, '#3BA7F0', 3.4) + P('M-10 -16 V18 M10 -16 V18', 'none', 3, '#1F6FB0') + heart(0, 2, 0.7, 0, 2), x, y, s);
const hundred = (x, y, s = 1, r = 0) => {
  const d = 'M-25 -10 L-19 -14 L-19 12 M-9 -1 C-9 -19 7 -19 7 -1 C7 17 -9 17 -9 -1 M13 -1 C13 -19 29 -19 29 -1 C29 17 13 17 13 -1 M-26 22 L30 18 M-18 30 L24 27';
  return g(P(d, 'none', 10) + P(d, 'none', 5, RED), x, y, s, r);
};
const pillow = (x, y, s = 1, fill = '#BBD7FF', r = 0) =>
  g(P('M-34 -16 Q-38 -24 -29 -22 Q0 -17 29 -22 Q38 -24 34 -16 Q29 0 34 16 Q38 24 29 22 Q0 17 -29 22 Q-38 24 -34 16 Q-29 0 -34 -16Z', fill, 3.4), x, y, s, r);

/* -------------------------------- face ------------------------------- */

function eyes(kind, fx, fy) {
  const y = 5 + fy;
  const L = -21 + fx;
  const R = 21 + fx;
  const pair = (f) => f(L, y, -1) + f(R, y, 1);
  const dot = (x, yy, s = 1) => E(x, yy, 6.4 * s, 8.2 * s, INK, 0) + C(x + 2 * s, yy - 2.8 * s, 2.3 * s, '#FFFFFF', 0) + C(x - 1.8 * s, yy + 3 * s, 1.1 * s, '#FFFFFF', 0);
  const line = (d) => P(d, 'none', 4.2);
  switch (kind) {
    case 'happy': return pair((x, yy) => line(`M${x - 8} ${yy + 3} Q${x} ${yy - 8} ${x + 8} ${yy + 3}`));
    case 'closed': return pair((x, yy) => line(`M${x - 8} ${yy - 1} Q${x} ${yy + 7} ${x + 8} ${yy - 1}`));
    case 'squint': return line(`M${L - 7} ${y - 6} L${L + 6} ${y} L${L - 7} ${y + 6} M${R + 7} ${y - 6} L${R - 6} ${y} L${R + 7} ${y + 6}`);
    case 'wink': return dot(L, y) + line(`M${R - 8} ${y + 3} Q${R} ${y - 7} ${R + 8} ${y + 3}`);
    case 'heart': return pair((x, yy) => heart(x, yy + 1, 0.98, 0, 2.2));
    case 'star': return pair((x, yy) => star(x, yy, 0.98));
    case 'wide': return pair((x, yy) => C(x, yy, 11, '#FFFFFF', 3.2) + C(x, yy, 3.6, INK, 0));
    case 'big': return pair((x, yy) => dot(x, yy, 1.35));
    case 'teary': return pair((x, yy) => E(x, yy, 9.5, 11, INK, 0) + C(x + 3.2, yy - 4.4, 3.8, '#FFFFFF', 0) + C(x - 3.6, yy + 2, 2, '#FFFFFF', 0) + `<path d="M${x - 7.6} ${yy + 5} Q${x} ${yy + 1.5} ${x + 7.6} ${yy + 5} Q${x + 5} ${yy + 10.6} ${x} ${yy + 10.8} Q${x - 5} ${yy + 10.6} ${x - 7.6} ${yy + 5}Z" fill="#8FD6FA"/>`);
    case 'x': return pair((x, yy) => line(`M${x - 6} ${yy - 6} L${x + 6} ${yy + 6} M${x + 6} ${yy - 6} L${x - 6} ${yy + 6}`));
    case 'half': return pair((x, yy) => `<path d="M${x - 8} ${yy - 1} H${x + 8} A8 8.5 0 0 1 ${x - 8} ${yy - 1}Z" fill="${INK}"/>` + line(`M${x - 10} ${yy - 1} H${x + 10}`) + C(x + 2.6, yy + 2.4, 1.7, '#FFFFFF', 0));
    case 'side': return pair((x, yy) => E(x, yy, 10, 8.4, '#FFFFFF', 3) + C(x + 4.6, yy + 0.6, 4, INK, 0) + line(`M${x - 11} ${yy - 5} H${x + 11}`));
    case 'up': return pair((x, yy) => C(x, yy, 10, '#FFFFFF', 3) + C(x + 3, yy - 4.4, 4, INK, 0));
    case 'dizzy': return pair((x, yy) => P(`M${x} ${yy} C${x + 3} ${yy - 4} ${x - 5} ${yy - 5} ${x - 5} ${yy + 1} C${x - 5} ${yy + 8} ${x + 8} ${yy + 7} ${x + 8} ${yy - 1} C${x + 8} ${yy - 10} ${x - 9} ${yy - 11} ${x - 10} ${yy}`, 'none', 3));
    case 'peek': return pair((x, yy) => dot(x, yy, 0.95));
    case 'none': return '';
    default: return pair((x, yy) => dot(x, yy));
  }
}

function brows(kind, fx, fy) {
  const y = -9 + fy;
  const L = -21 + fx;
  const R = 21 + fx;
  const line = (d) => P(d, 'none', 4.2);
  switch (kind) {
    case 'angry': return line(`M${L - 9} ${y - 4} L${L + 8} ${y + 3} M${R + 9} ${y - 4} L${R - 8} ${y + 3}`);
    case 'sad': return line(`M${L - 8} ${y} Q${L} ${y - 5} ${L + 7} ${y - 6} M${R + 8} ${y} Q${R} ${y - 5} ${R - 7} ${y - 6}`);
    case 'up': return line(`M${L - 6} ${y - 6} Q${L} ${y - 11} ${L + 6} ${y - 6} M${R - 6} ${y - 6} Q${R} ${y - 11} ${R + 6} ${y - 6}`);
    case 'one': return line(`M${L - 8} ${y + 1} L${L + 7} ${y + 1} M${R - 7} ${y - 6} Q${R + 2} ${y - 14} ${R + 9} ${y - 6}`);
    default: return '';
  }
}

function mouth(kind, fx, fy) {
  const x = fx * 1.25;
  const y = 24 + fy;
  const line = (d, w = 3.4) => P(d, 'none', w);
  const open = (w, h) => P(`M${x - w} ${y - 1} Q${x} ${y + 2} ${x + w} ${y - 1} Q${x + w * 0.9} ${y + h} ${x} ${y + h} Q${x - w * 0.9} ${y + h} ${x - w} ${y - 1}Z`, '#8E2338', 3.2) + `<path d="M${x - w * 0.55} ${y + h - 2.6} Q${x} ${y + h * 0.42} ${x + w * 0.55} ${y + h - 2.6} Q${x} ${y + h} ${x - w * 0.55} ${y + h - 2.6}Z" fill="#FF8FA3"/>`;
  switch (kind) {
    case 'open': return open(9, 12);
    case 'laugh': return open(13, 16);
    case 'frown': return line(`M${x - 7} ${y + 6} Q${x} ${y - 2} ${x + 7} ${y + 6}`);
    case 'cry': return P(`M${x - 11} ${y + 11} Q${x - 9} ${y - 2} ${x} ${y - 2} Q${x + 9} ${y - 2} ${x + 11} ${y + 11} Q${x} ${y + 6} ${x - 11} ${y + 11}Z`, '#8E2338', 3.2);
    case 'o': return E(x, y + 4, 5.2, 6.6, '#8E2338', 3);
    case 'O': return E(x, y + 6, 8, 10, '#8E2338', 3.2) + `<ellipse cx="${x}" cy="${y + 11}" rx="4.6" ry="3.4" fill="#FF8FA3"/>`;
    case 'flat': return line(`M${x - 8} ${y + 3} H${x + 8}`);
    case 'wavy': return line(`M${x - 10} ${y + 4} Q${x - 6.5} ${y - 1} ${x - 3} ${y + 4} T${x + 4} ${y + 4} T${x + 11} ${y + 3}`);
    case 'teeth': return Rr(x - 13, y - 2, 26, 12, 5, '#FFFFFF', 3) + P(`M${x - 12} ${y + 4} H${x + 12} M${x - 5} ${y - 1} V${y + 9} M${x + 4} ${y - 1} V${y + 9}`, 'none', 1.7);
    case 'tongue': return line(`M${x - 9} ${y} Q${x} ${y + 7} ${x + 9} ${y}`) + P(`M${x - 1} ${y + 3.4} V${y + 9} A5 5 0 0 0 ${x + 9} ${y + 9} V${y + 1}Z`, '#FF7E97', 2.8);
    case 'kiss': return line(`M${x - 2} ${y - 3} Q${x + 7} ${y - 1} ${x} ${y + 2} Q${x + 7} ${y + 5} ${x - 2} ${y + 8}`);
    case 'smirk': return line(`M${x - 7} ${y + 3} Q${x + 3} ${y + 7} ${x + 10} ${y - 2}`);
    case 'drool': return open(9, 11) + tear(x + 9, y + 12, 0.75);
    case 'yawn': return E(x, y + 7, 10.5, 11, '#8E2338', 3.2) + `<ellipse cx="${x}" cy="${y + 13}" rx="6" ry="3.6" fill="#FF8FA3"/>`;
    case 'zip': return line(`M${x - 13} ${y + 3} H${x + 13}`) + P([-9, -4.5, 0, 4.5, 9].map((d) => `M${x + d} ${y - 0.6} V${y + 6.6}`).join(' '), 'none', 2.4) + Rr(x + 12, y, 6, 8, 2, '#C9D1DE', 2.2);
    case 'pout': return line(`M${x - 5} ${y + 4} Q${x} ${y - 1} ${x + 5} ${y + 4}`);
    case 'none': return '';
    default: return line(`M${x - 9} ${y - 0.5} Q${x - 4.5} ${y + 5.5} ${x} ${y - 0.5} Q${x + 4.5} ${y + 5.5} ${x + 9} ${y - 0.5}`);
  }
}

/* -------------------------- things on the head ------------------------ */

const HATS = {
  party: () => g(P('M-19 6 L0 -40 L19 6 Q0 13 -19 6Z', '#3BA7F0', 3.4) + P('M-13 -8 L11 -14 M-8 -21 L6 -26 M-17 4 L17 -1', 'none', 3.4, '#FFC93C') + C(0, -41, 6.5, RED, 2.8), 2, -44, 1, 6),
  police: () => P('M-41 -34 Q-46 -66 0 -68 Q46 -66 41 -34 Q0 -46 -41 -34Z', '#2F5DA8', 3.8) + P('M-41 -34 Q0 -47 41 -34 Q42 -27 38 -25 Q0 -38 -38 -25 Q-42 -27 -41 -34Z', '#22375F', 3.2) + star(0, -51, 0.95),
  detective: () => P('M-56 -26 Q-40 -38 0 -39 Q40 -38 56 -26 Q34 -18 0 -21 Q-34 -18 -56 -26Z', '#8A6A48', 3.6) + P('M-35 -33 Q-35 -68 0 -68 Q35 -68 35 -33 Q0 -44 -35 -33Z', '#A98357', 3.8) + P('M-35 -36 Q0 -47 35 -36 L35 -43 Q0 -55 -35 -43Z', '#5E4630', 2.6),
  night: () => P('M-46 -22 Q-34 -66 8 -62 Q52 -58 66 -14 Q50 -30 40 -27 Q0 -46 -46 -22Z', '#7C8CF0', 3.8) + P('M-48 -18 Q0 -44 46 -20 Q48 -30 42 -33 Q0 -55 -46 -32 Q-51 -26 -48 -18Z', '#E8ECFF', 3.4) + C(66, -11, 8, '#FFFFFF', 3) + star(4, -53, 0.5),
  beanie: () => P('M-46 -18 Q-44 -64 0 -64 Q44 -64 46 -18 Q0 -36 -46 -18Z', '#3BA7F0', 3.8) + P('M-49 -14 Q0 -38 49 -14 Q52 -25 46 -30 Q0 -50 -46 -30 Q-52 -25 -49 -14Z', '#DDF3FF', 3.4) + C(0, -66, 10, '#FFFFFF', 3.2),
  halo: () => E(0, -62, 26, 8, 'none', 9.5) + E(0, -62, 26, 8, 'none', 4.4, '#FFD23F'),
  horns: () => P('M-30 -38 C-42 -48 -40 -62 -33 -68 C-32 -56 -22 -52 -14 -46Z', RED, 3.4) + P('M30 -38 C42 -48 40 -62 33 -68 C32 -56 22 -52 14 -46Z', RED, 3.4),
  phones: () => P('M-54 6 C-60 -70 60 -70 54 6', 'none', 12) + P('M-54 6 C-60 -70 60 -70 54 6', 'none', 5.4, '#6366F1') + Rr(-65, -6, 18, 30, 8, '#8B8DF7', 3.6) + Rr(47, -6, 18, 30, 8, '#8B8DF7', 3.6),
  ice: () => g(P('M-22 -2 Q-24 -18 -6 -18 L8 -18 Q26 -17 22 0 Q14 9 0 8 Q-16 9 -22 -2Z', '#8FD0FF', 3.4) + Rr(-7, -25, 14, 9, 3, RED, 3), 0, -40, 1, -6),
  crown: () => P('M-22 -38 L-27 -62 L-12 -52 L0 -70 L12 -52 L27 -62 L22 -38 Q0 -46 -22 -38Z', '#FFC93C', 3.4) + C(0, -52, 3.4, RED, 1.6),
  boom: () => P('M-30 -34 L-52 -48 L-34 -56 L-42 -78 L-20 -68 L-8 -92 L6 -70 L28 -86 L28 -62 L52 -58 L34 -46 L32 -34 Q0 -46 -30 -34Z', '#FF7A3D', 3.8) + `<path d="M-20 -40 L-32 -48 L-21 -54 L-25 -64 L-11 -59 L-5 -74 L5 -59 L18 -68 L18 -55 L33 -54 L22 -45 L20 -40 Q0 -47 -20 -40Z" fill="#FFD23F"/>`,
  wig: () => [[-46, -20, 15], [-38, -40, 16], [46, -20, 15], [38, -40, 16], [-54, 0, 12], [54, 0, 12]].map(([x, y, r], i) => C(x, y, r, ['#FF7A3D', '#3BA7F0', '#22B573'][i % 3], 3.4)).join(''),
  bow: () => g(P('M0 0 C-8 -14 -22 -12 -20 0 C-22 12 -8 12 0 0 C8 12 22 12 20 0 C22 -12 8 -14 0 0Z', RED, 3) + C(0, 0, 4.6, '#FF6F8E', 2.6), 34, -36, 0.86, 24),
  flower: () => g([0, 72, 144, 216, 288].map((a) => C(Math.cos((a * Math.PI) / 180) * 7, Math.sin((a * Math.PI) / 180) * 7, 5.6, '#FF8FB0', 2.2)).join('') + C(0, 0, 4.4, '#FFD23F', 2), 36, -34, 1),
};

const ON_FACE = {
  shades: (x, y) => g(P('M-36 -6 H36 M-36 -6 L-48 -10 M36 -6 L48 -10', 'none', 5) + P('M-35 -7 H-5 Q-4 14 -20 14 Q-35 14 -35 -7Z M35 -7 H5 Q4 14 20 14 Q35 14 35 -7Z', '#22202B', 3.4) + P('M-29 -2 L-20 8 M11 -2 L20 8', 'none', 3, '#FFFFFF', 'stroke-opacity=".7"'), x, y + 4),
  nerd: (x, y) => g(C(-21, 0, 15, '#FFFFFF', 4.2, INK, 'fill-opacity=".22"') + C(21, 0, 15, '#FFFFFF', 4.2, INK, 'fill-opacity=".22"') + P('M-6 0 Q0 -5 6 0 M-36 -2 L-48 -6 M36 -2 L48 -6', 'none', 4.2), x, y + 5),
  monocle: (x, y) => g(C(21, 0, 14, '#DDF3FF', 4, '#C98A1C', 'fill-opacity=".22"') + P('M33 8 Q42 24 36 40', 'none', 2.8, '#C98A1C'), x, y + 5),
  d3: (x, y) => g(P('M-38 -10 H38 V6 Q36 12 24 12 H10 Q4 12 0 4 Q-4 12 -10 12 H-24 Q-36 12 -38 6Z', '#FFFFFF', 3.4) + Rr(-32, -6, 26, 13, 4, '#3BA7F0', 2.4) + Rr(6, -6, 26, 13, 4, '#FF4D5E', 2.4), x, y + 4),
};

/* ------------------------------ costumes ------------------------------ */

// A soft animal hood: the teddy's face looks out of it, the body wears the same suit
const HOODS = {
  puppy: { c: '#C98B5C', b: '#F6E2C6', ears: () => '', over: () => P('M-38 -34 C-66 -40 -72 -2 -58 16 C-46 18 -44 -8 -34 -22Z', '#8F5A30', 3.8) + P('M38 -34 C66 -40 72 -2 58 16 C46 18 44 -8 34 -22Z', '#8F5A30', 3.8) },
  cat: { c: '#F7A548', b: '#FFE3BC', ears: () => P('M-50 -18 L-46 -64 L-14 -44Z', '#F7A548', 3.8) + P('M-42 -30 L-41 -50 L-25 -41Z', '#FFB9C4', 0, 'none') + P('M50 -18 L46 -64 L14 -44Z', '#F7A548', 3.8) + P('M42 -30 L41 -50 L25 -41Z', '#FFB9C4', 0, 'none'), over: () => P('M0 -46 V-33 M-11 -44 V-35 M11 -44 V-35', 'none', 4.4, '#C9701C') },
  panda: { c: '#FFFFFF', b: '#FFFFFF', limbs: '#3A3140', ears: () => C(-40, -36, 17, '#3A3140') + C(40, -36, 17, '#3A3140'), over: () => '', patches: true },
  bunny: { c: '#FFD3DE', b: '#FFFFFF', ears: () => [-1, 1].map((k) => g(E(0, -30, 13, 34, '#FFD3DE', 3.8) + E(0, -28, 6, 23, '#FF9FB6', 0), k * 20, -34, 1, k * 11)).join(''), over: () => '' },
  penguin: { c: '#3F5877', b: '#FFFFFF', ears: () => '', over: () => P('M-9 -34 Q0 -44 9 -34 Q0 -22 -9 -34Z', '#FFB627', 3) },
  chick: { c: '#FFD84D', b: '#FFF1B8', ears: () => P('M-7 -44 C-16 -60 -4 -62 0 -50 C0 -68 14 -66 9 -44Z', '#FFD84D', 3.6), over: () => P('M-8 -34 Q0 -42 8 -34 Q0 -24 -8 -34Z', '#FF8A2B', 2.8) },
  frog: { c: '#6CC46A', b: '#DDF5C8', ears: () => [-1, 1].map((k) => C(k * 27, -44, 17, '#6CC46A') + C(k * 27, -46, 9.5, '#FFFFFF', 2.8) + C(k * 27, -45, 4.4, INK, 0)).join(''), over: () => '' },
  bee: { c: '#FFD23F', b: '#FFD23F', stripes: true, ears: () => [-1, 1].map((k) => P(`M${k * 14} -44 Q${k * 16} -62 ${k * 28} -64`, 'none', 4.4) + C(k * 30, -65, 6, INK, 0)).join(''), over: () => '' },
  unicorn: { c: '#FFFFFF', b: '#F6ECFF', ears: () => P('M-46 -26 L-46 -56 L-24 -44Z', '#FFFFFF', 3.6) + P('M46 -26 L46 -56 L24 -44Z', '#FFFFFF', 3.6) + P('M-30 -44 C-62 -40 -72 -6 -60 26 C-52 20 -52 6 -46 -4Z', '#A66BF0', 3.4) + P('M-26 -46 C-54 -44 -62 -18 -54 4 C-46 -2 -46 -12 -36 -24Z', '#FF8FB0', 3), over: () => P('M-9 -40 L0 -82 L9 -40Z', '#FFD23F', 3.6) + P('M-6 -50 L7 -54 M-4 -61 L5 -64', 'none', 2.8) },
  koala: { c: '#AAB4C4', b: '#EEF1F6', ears: () => [-1, 1].map((k) => C(k * 46, -26, 22, '#AAB4C4') + C(k * 46, -25, 12, '#F8D5DC', 0)).join(''), over: () => '' },
};

/* -------------------------------- arms ------------------------------- */

// [shoulder, elbow, paw] for the arm on the viewer's right; the left one mirrors it
const ARMS = {
  down: [[26, 60], [42, 68], [40, 80]],
  out: [[25, 60], [48, 64], [66, 52]],
  low: [[25, 60], [46, 74], [62, 80]],
  up: [[25, 60], [60, 58], [70, 18]],
  high: [[25, 60], [66, 50], [66, -8]],
  wave: [[25, 60], [58, 62], [72, 30]],
  cheek: [[25, 62], [54, 62], [45, 32]],
  head: [[25, 62], [74, 44], [50, -14]],
  mouth: [[25, 62], [36, 58], [9, 36]],
  chin: [[25, 62], [34, 66], [14, 46]],
  chest: [[25, 60], [40, 78], [12, 74]],
  belly: [[25, 60], [46, 76], [15, 80]],
  hold: [[25, 60], [44, 74], [24, 80]],
  hip: [[25, 60], [58, 66], [34, 80]],
  eyes: [[25, 62], [48, 50], [22, 10]],
  shrug: [[25, 62], [46, 82], [66, 58]],
  cross: [[27, 58], [32, 80], [-12, 72]],
  front: [[25, 60], [34, 74], [40, 70]],
  pray: [[25, 60], [38, 78], [5, 62]],
  stop: [[25, 60], [44, 64], [58, 44]],
};
const armPoints = (side, a) => {
  const k = side === 'L' ? -1 : 1;
  const pts = typeof a === 'string' ? ARMS[a].map(([x, y]) => [x * k, y]) : a;
  return pts;
};
const PAWS = {
  thumb: (x, y, f) => Rr(x - 5, y - 22, 10, 18, 5, f, 3.4) + C(x, y, 11.4, f, 3.4) + `<path d="M${x - 3.2} ${y - 10} V${y - 4} H${x + 3.2} V${y - 10}Z" fill="${f}"/>`,
  point: (x, y, f) => Rr(x - 4.4, y - 24, 8.8, 20, 4.4, f, 3.4) + C(x, y, 11, f, 3.4) + `<path d="M${x - 2.6} ${y - 11} V${y - 4} H${x + 2.6} V${y - 11}Z" fill="${f}"/>`,
  peace: (x, y, f) => g(Rr(-4.2, -25, 8.4, 20, 4.2, f, 3.2), x - 4, y, 1, -16) + g(Rr(-4.2, -25, 8.4, 20, 4.2, f, 3.2), x + 4, y, 1, 16) + C(x, y, 11, f, 3.4),
  ok: (x, y, f) => [44, 20, -4].map((a) => g(Rr(-4.4, -33, 8.8, 26, 4.4, f, 3.2), x + 3, y, 1, a)).join('') + C(x, y, 11.6, f, 3.4) + C(x - 11, y - 12, 8.4, 'none', 12.4) + C(x - 11, y - 12, 8.4, 'none', 6, f) + `<circle cx="${x - 2}" cy="${y - 3}" r="6.4" fill="${f}"/>`,
  open: (x, y, f, pad) => C(x, y, 13, f, 3.4) + E(x, y + 2, 5.4, 4.6, pad, 0) + [-6, 0, 6].map((d) => C(x + d, y - 6 + Math.abs(d) * 0.3, 2.1, pad, 0)).join(''),
};
function armSvg(side, a, fur, o = {}) {
  const [s, e, h] = armPoints(side, a);
  const d = `M${n(s[0])} ${n(s[1])} Q${n(e[0])} ${n(e[1])} ${n(h[0])} ${n(h[1])}`;
  const sleeve = o.sleeve || fur.fur;
  return P(d, 'none', 23.6) + P(d, 'none', 16.6, sleeve) + (o.paw ? PAWS[o.paw](h[0], h[1], sleeve, fur.pad) : '');
}

/* ------------------------------- the teddy ---------------------------- */

const HEAD = 'M0 -46 C34 -46 55 -24 55 5 C55 34 31 46 0 46 C-31 46 -55 34 -55 5 C-55 -24 -34 -46 0 -46Z';
const BUST = 'M-26 34 C-34 46 -38 58 -38 72 L38 72 C38 58 34 46 26 34Z'; // sitting behind a table
const BODY = 'M-26 34 C-38 52 -43 84 -28 94 Q0 101 28 94 C43 84 38 52 26 34Z';

/**
 * One teddy. x, y, s: where the head's middle goes and its size; flip mirrors it; rot turns all of it.
 *   fur 'honey' | 'cream'; eyes, brow, mouth: see above; look [dx, dy]: which way the face points
 *   L, R: arms (a name from ARMS, or three points); Lp, Rp: a paw shape; tilt: the head's own turn
 *   legs 'stand' | 'sit' | 'run' | 'jump' | 'kneel' | 'none'; hat, wears (on the face), hood; blush
 *   tint: a colour over the face (angry, cold); front / back: extra drawing in the teddy's units
 */
function teddy(o = {}) {
  const f = FURS[o.fur || 'honey'];
  const hood = o.hood ? HOODS[o.hood] : null;
  const suit = hood ? hood.limbs || hood.c : f.fur;
  const suitBody = hood ? hood.c : f.fur;
  const [fx, fy] = o.look || [0, 0];
  const legs = o.legs || 'stand';
  const foot = (x, y, rx = 15, ry = 11, r = 0) => g(E(0, 0, rx, ry, suit), x, y, 1, r);
  const sole = (x, y, r = 0, s = 1) => g(E(0, 0, 14.5, 16, suit) + E(0, 4, 6.6, 6, f.pad, 0) + [-6.4, 0, 6.4].map((d) => C(d, -6 + Math.abs(d) * 0.32, 2.5, f.pad, 0)).join(''), x, y, s, r);
  let feetBack = '';
  let feetFront = '';
  if (legs === 'stand') feetBack = foot(-18, 94) + foot(18, 94);
  if (legs === 'sit') feetFront = sole(-31, 90, -14) + sole(31, 90, 14);
  if (legs === 'jump') feetBack = foot(-28, 93, 15, 11, 38) + foot(28, 93, 15, 11, -38);
  if (legs === 'run') feetBack = foot(-34, 86, 16, 11, 50) + foot(26, 95, 16, 11, -18);
  if (legs === 'kneel') feetBack = foot(-28, 92, 20, 10) + foot(22, 94, 16, 11);

  const arms = ['L', 'R'].filter((k) => o[k] !== null).map((k) => armSvg(k, o[k] || 'down', f, { paw: o[`${k}p`], sleeve: suit }));
  const stripes = hood?.stripes ? `<path d="M-36 60 Q0 68 36 60 L38 70 Q0 78 -38 70Z M-37 80 Q0 88 37 80 L31 91 Q0 97 -31 91Z" fill="${INK}"/>` : '';
  const body = o.only === 'head' ? '' : o.only === 'bust' ? P(BUST, suitBody, 4) :
    P(BODY, suitBody, 4) +
    (hood?.stripes ? stripes : E(0, 76, 20.5, 17.5, hood ? hood.b : f.belly, 0)) +
    (hood?.stripes ? P(BODY, 'none', 4) : '');

  const headFur = hood ? hood.c : f.fur;
  const ears = hood ? hood.ears() : [-1, 1].map((k) => C(k * 39, -33, 17.5, f.fur, 4) + C(k * 39, -32, 9.6, f.ear, 0)).join('');
  const face =
    (hood ? E(0, 9, 43, 32, f.fur, 3) : `<path d="M-34 -30 Q-22 -40 -8 -41" stroke="#FFFFFF" stroke-opacity=".45" stroke-width="5" fill="none" stroke-linecap="round"/>`) +
    (hood?.patches ? E(-21 + fx, 5 + fy, 13, 14, '#3A3140', 0, INK, `transform="rotate(20 ${-21 + fx} ${5 + fy})"`) + E(21 + fx, 5 + fy, 13, 14, '#3A3140', 0, INK, `transform="rotate(-20 ${21 + fx} ${5 + fy})"`) : '') +
    (o.tint ? `<path d="${HEAD}" fill="${o.tint}" opacity="${o.tintA || 0.45}"/>` + P(HEAD, 'none', 4) : '') +
    (o.robber ? P(`M-54 -2 Q-30 -10 0 -5 Q30 -10 54 -2 Q56 10 52 15 Q30 22 ${fx} 14 Q-30 22 -52 15 Q-56 10 -54 -2Z`, '#2B2633', 3) + C(-21 + fx, 5 + fy, 10.5, '#FFFFFF', 0) + C(21 + fx, 5 + fy, 10.5, '#FFFFFF', 0) : '') +
    (o.blush === false ? '' : E((hood ? -31 : -37) + fx * 0.8, 19 + fy, hood ? 7 : 8.6, 6, '#FF7E97', 0, INK, `opacity="${o.blush || 0.55}"`) + E((hood ? 31 : 37) + fx * 0.8, 19 + fy, hood ? 7 : 8.6, 6, '#FF7E97', 0, INK, `opacity="${o.blush || 0.55}"`)) +
    E(fx * 1.25, 21 + fy, 17, 12.5, f.muzzle, 0) +
    eyes(o.eyes, fx, fy) +
    brows(o.brow, fx, fy) +
    mouth(o.mouth, fx, fy) +
    (o.nose === 'clown' ? C(fx * 1.25, 14 + fy, 9, RED, 3) : `<path d="M${fx * 1.25 - 6.4} ${12.4 + fy} Q${fx * 1.25} ${9 + fy} ${fx * 1.25 + 6.4} ${12.4 + fy} Q${fx * 1.25 + 4} ${19 + fy} ${fx * 1.25} ${19 + fy} Q${fx * 1.25 - 4} ${19 + fy} ${fx * 1.25 - 6.4} ${12.4 + fy}Z" fill="${INK}"/>`) +
    (o.wears ? ON_FACE[o.wears](fx, fy) : '');
  const hats = [].concat(o.hat || []);
  const hat = hats.map((h) => HATS[h]()).join('');
  const wig = hats.includes('wig'); // hair goes behind the face
  const clip = o.fur === 'cream' && !hood && !hats.length && o.clip !== false ? HATS.bow() : '';
  const head = `<g transform="rotate(${o.tilt || 0} 0 40)">${ears}${wig ? hat : ''}${P(HEAD, headFur, 4)}${face}${hood ? hood.over() : ''}${wig ? '' : hat}${clip}${o.onHead || ''}</g>`;

  const scarf = o.scarf ? P('M-31 40 Q0 58 31 40 Q36 50 30 56 Q0 70 -30 56 Q-36 50 -31 40Z', o.scarf, 3.4) + P('M14 58 L22 82 L34 78 L26 54Z', o.scarf, 3.4) : '';
  const neck = o.scarf ? scarf : (o.fur || 'honey') === 'honey' && !hood && o.tie !== false
    ? g(P('M0 0 C-7 -10 -17 -9 -16 0 C-17 9 -7 10 0 0 C7 10 17 9 16 0 C17 -9 7 -10 0 0Z', RED, 2.8) + C(0, 0, 4, '#FF6F8E', 2.2), 0, 54)
    : '';
  const armsTop = o.armsUnder ? '' : arms.join('');
  const armsLow = o.armsUnder ? arms.join('') : '';
  const inner = (o.back || '') + feetBack + body + feetFront + armsLow + head + neck + (o.mid || '') + armsTop + (o.front || '');
  return place(o, inner);
}
const place = (o, inner) =>
  `<g transform="translate(${n(o.x ?? 120)} ${n(o.y ?? 98)}) rotate(${o.rot || 0}) scale(${(o.flip ? -1 : 1) * (o.s || 1.22)} ${o.s || 1.22})">${inner}</g>`;
/** One arm of a teddy drawn on its own, e.g. over the other teddy in a hug. */
const armOf = (o, side, a, paw) => place(o, armSvg(side, a, FURS[o.fur || 'honey'], { paw }));

/**
 * The whole picture: a white die-cut edge around everything, so it stands out on any wallpaper.
 * Drawings use a 240 box; there is room around it, and build.cjs crops to what was drawn.
 */
const sheet = (body, size = 320) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-40 -40 320 320">
<defs><filter id="cut" x="-40" y="-40" width="320" height="320" filterUnits="userSpaceOnUse">
<feGaussianBlur in="SourceAlpha" stdDeviation="2.6" result="b"/>
<feComponentTransfer in="b" result="t"><feFuncA type="linear" slope="22" intercept="-0.9"/></feComponentTransfer>
<feFlood flood-color="#FFFFFF"/><feComposite in2="t" operator="in" result="w"/>
<feMerge><feMergeNode in="w"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<g filter="url(#cut)">${body}</g></svg>`;

module.exports = {
  INK, RED, FURS, g, P, E, C, Rr, heart, sparkle, star, tear, qmark, emark, zed, check, cross, note, anger, puff, cloud, lines, rays, confetti, snow, flame,
  arrowHeart, bubble, speech, dots3, rose, envelope, ringBox, popcorn, phone, handset, cake, pizza, trophy, gift, moon, sun, mug, steam, glass, magnifier, sack, lock,
  house, hourglass, laptop, popper, butterfly, siren, thermometer, fork, spoon, wand, fan, suitcase, hundred, pillow, teddy, armOf, sheet, letterStroke,
};
