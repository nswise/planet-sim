// FACTIONS: every line people say and every note the faction system shows, in
// one place so it is easy to change (FACTIONS.md). Plain data: no code depends on
// the wording. Original writing; LORE.md is the reference for the setting.
//
// LINES[faction][key]: one is picked by factionmath.js lineKey/pickLine.
//   day / night: ordinary greetings; wary: you are not liked; warn: get away;
//   refuse: no help from them; hunted: they mean to kill you; trusted / sworn:
//   friends; heard: they notice the Choir listening to you (The Hum or worse).

export const LINES = {
  wardens: {
    day: [
      'Keep to the paths and keep your voice down. The waystations are open to the quiet.',
      'The Nail holds. It holds because we tend it. Walk on.',
      'You look cold. There is a hearth at every waystation, if you can find one standing.',
    ],
    night: [
      'Thirty hours of dark. Stay near a fire and do not sing.',
      'The Eye is bright tonight. Speak softly, if you must speak at all.',
    ],
    wary: [
      'I know your face. Do not give me a reason.',
      'Say what you want and go.',
    ],
    warn: [
      'Turn around. One more step and I draw.',
      'You are not welcome on the Wardens\' road. Go back the way you came.',
    ],
    refuse: [
      'Nothing for you here.',
      'Find your own fire.',
    ],
    hunted: ['There you are.', 'The Nail is owed a debt. You will pay it.'],
    trusted: [
      'Good to see a quiet one. The road is clear to the next waystation.',
      'You keep your voice low. That is rarer than you think.',
    ],
    sworn: ['Sister, brother, whatever you are: the Wardens stand with you.'],
    heard: [
      'There is a hum around you. Do you hear it? Stop speaking the Cant aloud.',
      'You carry the Choir\'s attention like a smell. Do not bring it to the waystation.',
    ],
  },
  scribes: {
    day: [
      'Every word is borrowed. The trick is to give it back before the lender notices.',
      'I am copying the stones at the ruin. Three words, and one I dare not write.',
      'Speak to me of words, if you have any. I trade in little else.',
    ],
    night: [
      'At night the Gloam runs thick and the ink runs thin. Mind your Verses.',
      'Sit, if you like. Do not light anything violet.',
    ],
    wary: ['I would rather not be seen talking to you.', 'Another time, perhaps.'],
    warn: ['Stay back. I have nothing worth killing for.'],
    refuse: ['I have nothing to teach you.', 'My notes are not for you.'],
    hunted: ['Help! Someone help!'],
    trusted: [
      'Ah, the careful one. I may have a word for you, if you can feed a scholar.',
      'Bring me ore or food and I will open a page you have not read.',
    ],
    sworn: ['You have earned the margin notes. Ask, and I will teach.'],
    heard: [
      'The Choir is listening to you. I can hear it humming in my teeth.',
      'You have been loud. The ones in wine-dark robes will come for you.',
    ],
  },
  folk: {
    day: [
      'Fair day. Mind the river, it eats the bank.',
      'Have you seen the Wardens on the road? I feel safer when they pass.',
      'The ground shook again this morning. Saal ringing, my mother would say.',
    ],
    night: [
      'Long night ahead. Keep your fire small and your mouth shut.',
      'Do not look up at the Eye too long. It looks back.',
    ],
    wary: ['People talk about you. Not kindly.', 'Keep your distance, stranger.'],
    warn: ['Stay away from me!'],
    refuse: ['I will not trade with you. Go.', 'Leave me be.'],
    hunted: ['Murderer!', 'Stay back, I am armed!'],
    trusted: ['Good to see a friendly face out here.', 'You helped my neighbour. We remember that.'],
    sworn: ['Our door is open to you.'],
    heard: [
      'Something hums around you. Are you one of those who speak to the sky?',
      'My dog will not stop barking at you. What have you been saying?',
    ],
  },
  heard: {
    day: ['You are only a murmur. Speak louder, and we will come.'],
    heard: [
      'We hear you. The Choir hears you. That is a gift, not a curse.',
      'You have a voice the sky listens to. Why waste it whispering?',
    ],
    sworn: [
      'Sibling. Pull, and keep pulling. One day it comes free.',
      'Speak, and do not be afraid of who listens.',
    ],
    warn: ['You turned us away. Now you turn your back at your peril.'],
    refuse: ['You are nothing to us.'],
    hunted: ['The Choir does not forgive a closed mouth.'],
  },
};

// The Cantor's offer (one exchange; E accepts, walking away refuses).
export const RECRUIT = {
  offer: (word) => `A Cantor in wine-dark robes stops before you: "The Choir hears you. We can teach you to answer it. Take the word ${word}, and help us pull the Nail." (E: accept · walk away: refuse)`,
  offerNoWord: 'A Cantor in wine-dark robes stops before you: "The Choir hears you. Stand with us, and help us pull the Nail." (E: accept · walk away: refuse)',
  accept: (word) => `You take the Cantor's hand. A word presses itself behind your teeth: ${word}. The Wardens will know.`,
  acceptNoWord: 'You take the Cantor\'s hand. The Wardens will know.',
  refuse: 'You turn away. Behind you the Cantor stops humming.',
  hostile: 'The Cantor raises a hand and begins to speak.',
  prompt: 'E: accept the Cantor\'s offer',
};

// The Heard's Verses and what they leave.
export const CANTOR = {
  shove: 'A Cantor speaks and the air shoves you back',
  kindle: 'A Cantor speaks and the ground at your feet catches',
  heard: 'Their Verse rings in your ears: the Choir hears that too',
  scrap: (word) => `In the Cantor's sleeve, a scrap of written Verse. You read it before you can stop yourself: ${word}.`,
  scrapNothing: 'In the Cantor\'s sleeve, a scrap of written Verse, in words you already know.',
};

// The Wardens' Founder Seal on your voice.
export const BOUND = {
  start: (s) => `A Warden speaks a Founder Seal at you: your voice is bound (${s} s)`,
  hud: (s) => `Your voice is bound by a Founder Seal · ${s} s`,
  cast: (s) => `You cannot speak a Verse: a Founder Seal binds your voice (${s} s)`,
};

// Talking and trading.
export const TALK = {
  prompt: (name) => `E: talk to the ${name}`,
  giftAsk: 'They eye your pack. (E again: share 0.5 kg of food)',
  giftDone: 'You share some food. They thank you, a little warmer than before.',
  giftNone: 'You have no food to share.',
  tradeOffer: (word, price) => `"I will teach you the word ${word} for ${price}." (E again: trade)`,
  tradeDone: (word) => `The Scribe writes ${word} in the margin of your mind. A fair trade.`,
  tradeNoPay: '"Bring me ore, worked metal or food: half a kilogram will do."',
  tradeNoWord: '"You know every word I would teach. The rest are not mine to give."',
  tradeToday: '"One page a day. Come back tomorrow."',
  wardenGift: (what) => `The Warden presses ${what} into your hand. "For the road."`,
  wardenGiftToday: '"I gave you what I could spare today."',
  wardenGiftCreative: '"You want for nothing, I see. Walk safe."',
};

// The Warden waystation when the Wardens hunt you.
export const WAYSTATION = {
  cache: 'The Warden cache is sealed with a Founder mark that was not there before. A scratched line under it: not for murderers.',
  rest: 'You cannot rest here. The Wardens\' hearth is closed to the one they hunt, and they will look for you here first.',
};

// The one-line notes when a standing changes (by faction, worse or better).
export const NOTES = {
  wardens: { worse: 'The Wardens will remember this.', better: 'The Wardens hear well of you.' },
  scribes: { worse: 'The Scribes will write this down.', better: 'The Scribes take note of you, kindly.' },
  folk: { worse: 'People will talk about this.', better: 'People speak well of you.' },
  heard: { worse: 'The Heard will not forget a closed mouth.', better: 'Somewhere, the Heard hum your name.' },
};
export const NEWS_LOST = 'No one lived to tell of it.';
export const SEEN = (n) => (n === 1 ? 'Someone saw that.' : `${n} people saw that.`);
