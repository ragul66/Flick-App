/**
 * Love-letter message status, shown instead of ticks (Settings → Chats → "Love letter ticks"):
 *
 *   sent       a closed grey letter                                   (like one grey tick)
 *   delivered  the grey letter sealed with a rose heart: it's in their postbox   (two grey ticks)
 *   read       a solid rose letter, white flap and heart, like 💌        (blue ticks)
 *
 * Drawn as small vector icons so they stay sharp at tick size. Shapes are kept simple on purpose:
 * at 19 px, thin overlapping lines turn into a scribble. `bg` is the bubble colour, used to cut the
 * seal and the heart out cleanly from the lines behind them.
 */

import React from 'react';
import Svg, { G, Path, Rect } from 'react-native-svg';

const HEART = 'M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z';
// The heart path's own centre in its 24 x 24 box
const HEART_CX = 12;
const HEART_CY = 12.1;

export const LETTER_LABELS = { sent: 'Sent', delivered: 'Delivered', read: 'Seen' };

/** A filled heart of `size` px centred on cx, cy; `ring` draws a cut-out border around it first. */
function Heart({ cx, cy, size, color, ring = null, ringWidth = 1.8 }) {
  const k = size / 24;
  const transform = `translate(${cx - HEART_CX * k} ${cy - HEART_CY * k}) scale(${k})`;
  return (
    <G transform={transform}>
      {ring && <Path d={HEART} fill={ring} stroke={ring} strokeWidth={(ringWidth * 2) / k} strokeLinejoin="round" />}
      <Path d={HEART} fill={color} />
    </G>
  );
}

/**
 * <LetterTick status="sent" | "delivered" | "read" color="#8A8F98" heart="#E11D48" bg="#FFEFB8" />
 *   color  the grey letter (sent / delivered)
 *   heart  the rose of the seal (delivered) and of the seen letter
 *   bg     the bubble colour behind the icon
 */
export default function LetterTick({ status = 'sent', color = '#8A8F98', heart = '#E11D48', bg = '#FFFFFF', size = 19 }) {
  const height = Math.round(size * (20 / 24));
  const label = LETTER_LABELS[status] || LETTER_LABELS.sent;
  const svgProps = { width: size, height, viewBox: '0 0 24 20', accessibilityRole: 'image', accessibilityLabel: label };

  if (status === 'read') {
    return (
      <Svg {...svgProps}>
        {/* solid rose letter with a white flap and heart: a love letter 💌 */}
        <Rect x={2} y={3.5} width={20} height={14.5} rx={2.6} fill={heart} />
        <Path d="M3.2 5 L12 11 L20.8 5" stroke="#FFFFFF" strokeWidth={1.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <Heart cx={12} cy={11.6} size={8.5} color="#FFFFFF" ring={heart} ringWidth={1.3} />
      </Svg>
    );
  }

  return (
    <Svg {...svgProps}>
      <G stroke={color} strokeWidth={1.7} fill="none" strokeLinecap="round" strokeLinejoin="round">
        <Rect x={2} y={4} width={20} height={13.5} rx={2.2} />
        <Path d="M2.8 5.2 L12 11.4 L21.2 5.2" />
      </G>
      {/* delivered: sealed with a rose heart where the flap closes */}
      {status === 'delivered' && <Heart cx={12} cy={11.8} size={10.5} color={heart} ring={bg} ringWidth={1.6} />}
    </Svg>
  );
}
