/**
 * Stickers: the built-in pack (Reactions, Love, Funny, Criminal, Mood, Cute, Hello, Party) and the message shape.
 * Every built-in one comes two ways: a big emoji, and Flick's teddies acting it out (one teddy, or
 * two when the tag is about us: "Hugs", "Cheers").
 *
 * A sticker is a message whose metadata is { type: 'sticker', sticker_id, ... }:
 *  - built-in: also `emoji`, `caption`, `color`, `ink` — everything needed to draw it, so a phone or
 *    Flick Web that doesn't know this sticker id yet still draws it the same way;
 *  - built-in with teddies: the same, plus `teddy`, the drawing's id (data/teddyArt.js). An app from
 *    before the teddies shows the emoji and caption instead;
 *  - my own (a picture I added): `media_url`, the picture on the server.
 * The message text is "🥰 Sticker" / "✨ Sticker": what the chat list, notifications and apps
 * from before stickers show.
 */

export const STICKER = 'sticker';

// Caption pill colours per category (`ink` is the caption's text colour on it)
const LOVE = { color: '#E11D48', ink: '#FFFFFF' };
const FUNNY = { color: '#F59E0B', ink: '#1F1300' };
const CRIMINAL = { color: '#FACC15', ink: '#111827', tape: true }; // caution-tape yellow and black
const MOOD = { color: '#6366F1', ink: '#FFFFFF' };
const HELLO = { color: '#0EA5E9', ink: '#FFFFFF' };
const PARTY = { color: '#10B981', ink: '#FFFFFF' };
const REACT = { color: '#7C3AED', ink: '#FFFFFF' };
const CUTE = { color: '#DB2777', ink: '#FFFFFF' };

// Every emoji here is from Unicode 12 (2019) or older, so it shows on older Android phones too
// instead of an empty box. Ids never change: messages already sent refer to them.
const pack = (category, style, list) =>
  list.map(([id, emoji, caption]) => ({ id: `${category}_${id}`, category, emoji, caption, ...style }));

export const STICKER_CATEGORIES = [
  { key: 'react', label: 'Reactions', icon: '😱' },
  { key: 'love', label: 'Love', icon: '❤️' },
  { key: 'funny', label: 'Funny', icon: '😂' },
  { key: 'criminal', label: 'Criminal', icon: '😈' },
  { key: 'mood', label: 'Mood', icon: '😎' },
  { key: 'cute', label: 'Cute', icon: '🐼' },
  { key: 'hello', label: 'Hello', icon: '👋' },
  { key: 'party', label: 'Party', icon: '🎉' },
];

export const BUILT_IN_STICKERS = [
  // Quick answers to what they just said
  ...pack('react', REACT, [
    ['omg', '😱', 'OMG'],
    ['no_way', '😲', 'No way!'],
    ['what', '😳', 'What?!'],
    ['yay', '🥳', 'Yay!'],
    ['nooo', '😩', 'Nooo'],
    ['whatever', '🙄', 'Whatever'],
    ['same', '🙋', 'Same'],
    ['so_true', '💯', 'So true'],
    ['nope', '🙅', 'Nope'],
    ['yesss', '✅', 'Yesss'],
    ['well_done', '👏', 'Well done'],
    ['hmm', '🤔', 'Hmm…'],
    ['awkward', '😬', 'Awkward'],
    ['idk', '🤷', 'Idk'],
    ['amazing', '🤩', 'Amazing'],
    ['finally', '🙌', 'Finally!'],
  ]),
  ...pack('love', LOVE, [
    ['love_you', '🥰', 'Love you'],
    ['miss_you', '🥺', 'Miss you'],
    ['hugs', '🤗', 'Hugs'],
    ['mwah', '😘', 'Mwah!'],
    ['mine', '💘', "You're mine"],
    ['cutie', '😍', 'Cutie'],
    ['forever', '💑', 'Forever'],
    ['3000', '💖', 'Love you 3000'],
    ['for_you', '🌹', 'For you'],
    ['letter', '💌', 'Love letter'],
    ['only_you', '🤍', 'Only you'],
    ['crush', '😻', 'Crush'],
    ['marry_me', '💍', 'Marry me?'],
  ]),
  ...pack('funny', FUNNY, [
    ['lol', '🤣', 'LOL'],
    ['dead', '💀', "I'm dead"],
    ['bruh', '😐', 'Bruh'],
    ['seriously', '🤦', 'Seriously?'],
    ['clown', '🤡', 'Clown'],
    ['popcorn', '🍿', 'Go on…'],
    ['sus', '🤨', 'Sus'],
    ['actually', '🤓', 'Actually…'],
    ['kidding', '😜', 'Just kidding'],
    ['crazy', '🤪', 'Crazy'],
    ['oops', '🙊', 'Oops'],
    ['sure', '🙃', 'Sure…'],
  ]),
  ...pack('criminal', CRIMINAL, [
    ['guilty', '😈', 'Guilty'],
    ['busted', '🚨', 'Busted!'],
    ['no_evidence', '🕵️', 'No evidence'],
    ['jail', '🚔', 'Jail. Now.'],
    ['innocent', '😇', "I'm innocent"],
    ['thug', '😎', 'Thug life'],
    ['partner', '🦹', 'Partner in crime'],
    ['lawyer', '🤐', 'Call my lawyer'],
    ['suspicious', '🧐', 'Suspicious'],
    ['locked_up', '🔒', 'Locked up'],
    ['secret', '🤫', 'Shhh… secret'],
    ['stole_heart', '💸', 'Stole your heart'],
    ['freeze', '👮', 'Freeze!'],
  ]),
  ...pack('mood', MOOD, [
    ['chill', '😌', 'Chill'],
    ['hmph', '😤', 'Hmph!'],
    ['crying', '😭', 'Crying'],
    ['sleepy', '😴', 'Sleepy'],
    ['hungry', '🤤', 'Hungry'],
    ['bored', '🥱', 'Bored'],
    ['shy', '🙈', 'Shy'],
    ['mind_blown', '🤯', 'Mind blown'],
    ['angry', '😡', 'Angry'],
    ['freezing', '🥶', 'Freezing'],
    ['so_hot', '🥵', 'So hot'],
    ['sick', '🤒', 'Sick'],
  ]),
  ...pack('cute', CUTE, [
    ['puppy', '🐶', 'Puppy eyes'],
    ['meow', '🐱', 'Meow'],
    ['panda', '🐼', 'Hug me'],
    ['bear', '🐻', 'Bear hug'],
    ['bunny', '🐰', 'Hop hop'],
    ['unicorn', '🦄', 'Magic'],
    ['penguin', '🐧', 'Waddle'],
    ['chick', '🐥', 'Hello cutie'],
    ['frog', '🐸', 'Ribbit'],
    ['butterflies', '🦋', 'Butterflies'],
    ['bee', '🐝', 'Bee mine'],
    ['koala', '🐨', 'Cuddles'],
  ]),
  ...pack('hello', HELLO, [
    ['hi', '👋', 'Hiii'],
    ['gm', '☀️', 'Good morning'],
    ['gn', '🌙', 'Good night'],
    ['bye', '✌️', 'Bye bye'],
    ['thanks', '🙏', 'Thank you'],
    ['sorry', '🙇', 'Sorry'],
    ['otw', '🏃', 'On my way'],
    ['wyd', '👀', 'Wyd?'],
    ['call_me', '📞', 'Call me'],
    ['home', '🏠', 'Reached home'],
    ['deal', '🤝', 'Deal'],
    ['brb', '⏳', 'BRB'],
  ]),
  ...pack('party', PARTY, [
    ['congrats', '🎉', 'Congrats!'],
    ['bday', '🎂', 'Happy birthday'],
    ['cheers', '🥂', 'Cheers'],
    ['winner', '🏆', 'Winner'],
    ['fire', '🔥', 'Fire'],
    ['lets_go', '💃', "Let's go!"],
    ['done', '👍', 'Done'],
    ['ok', '👌', 'Okay'],
    ['woohoo', '🎊', 'Woohoo!'],
    ['gift', '🎁', 'Gift for you'],
    ['vibes', '🎶', 'Vibes'],
    ['pizza', '🍕', 'Pizza time'],
  ]),
];

// The same tags with the teddies: `teddy` is the drawing, which has the emoji sticker's id
export const TEDDY_STICKERS = BUILT_IN_STICKERS.map((s) => ({ ...s, id: `teddy_${s.id}`, teddy: s.id }));

const BY_ID = new Map([...BUILT_IN_STICKERS, ...TEDDY_STICKERS].map((s) => [s.id, s]));
export const builtInSticker = (id) => BY_ID.get(id) || null;
export const stickersIn = (category) => BUILT_IN_STICKERS.filter((s) => s.category === category);
export const teddiesIn = (category) => TEDDY_STICKERS.filter((s) => s.category === category);

/** A message's sticker metadata, or null if it isn't a sticker. */
export const stickerOf = (metadata) => (metadata?.type === STICKER ? metadata : null);
export const isStickerMessage = (m) => !!stickerOf(m?.metadata);

/**
 * Metadata to send for a sticker: a built-in one (from the pack) or one of mine ({ id, url }).
 * Returns null for anything else.
 */
export function stickerMetadata(sticker) {
  if (!sticker?.id) return null;
  if (sticker.url) return { type: STICKER, sticker_id: String(sticker.id), media_url: sticker.url };
  const s = builtInSticker(sticker.id);
  if (!s) return null;
  return {
    type: STICKER,
    sticker_id: s.id,
    pack: 'flick',
    emoji: s.emoji,
    caption: s.caption,
    color: s.color,
    ink: s.ink,
    ...(s.tape ? { tape: true } : {}),
    ...(s.teddy ? { teddy: s.teddy } : {}),
  };
}

/** The message text for a sticker: "🥰 Sticker", or "✨ Sticker" for a picture. */
export const stickerText = (meta) => `${meta?.media_url ? '✨' : meta?.emoji || '✨'} Sticker`;

/**
 * What the tray shows for a sticker in a message (recents, "Add to my stickers"): a built-in one
 * by its id, a picture by its URL.
 */
export function stickerFromMetadata(meta) {
  const m = stickerOf(meta);
  if (!m) return null;
  if (m.media_url) return { id: String(m.sticker_id || m.media_url), url: m.media_url };
  if (builtInSticker(m.sticker_id)) return { id: m.sticker_id };
  return null;
}
