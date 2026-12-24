// Makes the teddy pictures (.webp) the phone app and Flick Web use, from teddy-source.cjs.
// Run it after changing a drawing. It needs `sharp`, which isn't part of the app, so install it elsewhere:
//
//   mkdir /tmp/teddies && cd /tmp/teddies && npm init -y && npm i sharp
//   NODE_PATH=/tmp/teddies/node_modules node assets/teddies/source/build.cjs ../Flick-web/src/assets/teddies
//
// Writes to assets/teddies, and to any other folder given.
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const drawings = require('./teddy-source.cjs');

const SIZE = 384; // a sticker is about 125 dp wide in a chat: sharp on 3x screens
const MARGIN = 4;
const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };
const outputs = [path.join(__dirname, '..'), ...process.argv.slice(2).map((p) => path.resolve(p))];

(async () => {
  let total = 0;
  for (const [id, svg] of Object.entries(drawings)) {
    // Drawn big, cropped to what's there, then made smaller to fill the square with an even margin
    const big = await sharp(Buffer.from(svg), { density: 72 * 3 }).png().toBuffer();
    const drawn = await sharp(big).trim({ background: { r: 0, g: 0, b: 0, alpha: 0 }, threshold: 1 }).png().toBuffer();
    const inner = SIZE - MARGIN * 2;
    const webp = await sharp(drawn)
      .resize(inner, inner, { fit: 'contain', background: CLEAR })
      .extend({ top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN, background: CLEAR })
      .webp({ quality: 86, alphaQuality: 90, effort: 6, smartSubsample: true })
      .toBuffer();
    total += webp.length;
    outputs.forEach((dir) => fs.writeFileSync(path.join(dir, `${id}.webp`), webp));
  }
  console.log(`${Object.keys(drawings).length} teddies, ${Math.round(total / 1024)} KB`);
})();
