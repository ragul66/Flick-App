// Source of the Flick for lovers logo (SVG strings). Render with any SVG tool, e.g. resvg:
//   node -e "const L=require('./logo-source.cjs'); require('fs').writeFileSync('icon.svg', L.rounded)"
// Flick for lovers: a white heart that is also a chat bubble (tail at the lower left), with a spark.
const HEART = 'M12 21s-7.5-4.7-9.6-9.4C.9 8.2 3 4.5 6.6 4.5c2.2 0 3.8 1.2 5.4 3.1 1.6-1.9 3.2-3.1 5.4-3.1 3.6 0 5.7 3.7 4.2 7.1C19.5 16.3 12 21 12 21z';
const TAIL = 'M5.6 15.0 L3.7 19.4 Q3.45 20.05 4.1 19.85 L8.9 17.75 Z';
const SPARK = (cx, cy, r) => `M${cx} ${cy - r} Q${cx + r * 0.18} ${cy - r * 0.18} ${cx + r} ${cy} Q${cx + r * 0.18} ${cy + r * 0.18} ${cx} ${cy + r} Q${cx - r * 0.18} ${cy + r * 0.18} ${cx - r} ${cy} Q${cx - r * 0.18} ${cy - r * 0.18} ${cx} ${cy - r}Z`;

// mark: the white heart bubble + sparks, drawn in a 1024 box with the mark taking `scale` of it
function mark(scale = 30, cx = 506, cy = 536, color = '#FFFFFF') {
  return `<g transform="translate(${cx} ${cy}) scale(${scale}) translate(-12 -12.8)" fill="${color}">
    <path d="${HEART}"/><path d="${TAIL}"/>
    <path d="${SPARK(21.2, 2.6, 1.9)}"/><path d="${SPARK(23.6, 6.2, 0.95)}" opacity="0.85"/>
  </g>`;
}
const BG = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
  <stop offset="0" stop-color="#FB6F8E"/><stop offset="0.55" stop-color="#E11D48"/><stop offset="1" stop-color="#B0103A"/>
</linearGradient>
<radialGradient id="glow" cx="0.3" cy="0.22" r="0.6"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.28"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient></defs>`;

const svg = (body, defs = BG) => `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${defs}${body}</svg>`;

module.exports = {
  // iOS: full square (iOS rounds the corners itself)
  square: svg(`<rect width="1024" height="1024" fill="url(#g)"/><rect width="1024" height="1024" fill="url(#glow)"/>${mark()}`),
  // Android legacy + logo: rounded square with its own corners
  rounded: svg(`<rect x="0" y="0" width="1024" height="1024" rx="230" fill="url(#g)"/><rect width="1024" height="1024" rx="230" fill="url(#glow)"/>${mark()}`),
  round: svg(`<circle cx="512" cy="512" r="512" fill="url(#g)"/><circle cx="512" cy="512" r="512" fill="url(#glow)"/>${mark(25)}`),
  // Android adaptive: 108dp canvas, the mark inside the 66dp safe circle
  adaptiveFg: svg(mark(17.5, 512, 530)),
  adaptiveBg: svg(`<rect width="1024" height="1024" fill="url(#g)"/><rect width="1024" height="1024" fill="url(#glow)"/>`),
  // Splash marks: white on transparent (screen background is rose)
  splashMark: svg(mark(30, 512, 530)),
  android12Splash: svg(mark(15, 512, 530)),
};
