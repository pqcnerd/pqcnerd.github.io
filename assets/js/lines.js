// What the eye says.
//
// It has no mouth, so these arrive as small clouds. Most lines are filled in
// from measurements taken at the moment of speaking (see moment() in
// main.js), because the eye prefers to be exact. A line that returns nothing
// does not apply just now and is skipped. How often the eye speaks is set by
// its key; one key in seven never speaks at all.

const n = (x) => Math.round(x).toLocaleString('en');
const count = (x, one, many = one + 's') => `${n(x)} ${Math.round(x) === 1 ? one : many}`;

export const LINES = {
  // On arrival.
  hello: [
    (m) => `Hello. I am ${m.name}: 1,184 bytes of public key, drawn as ${n(m.cells)} characters.`,
    (m) => `Oh, hello. You are the first thing I have seen. I opened ${count(m.age, 'second')} ago.`,
    (m) => `Hello. It is ${m.time} in Toronto and the sun is ${m.sun}.`,
    (m) => `Good ${m.daypart}. I am ${m.name}, and I am ${count(m.age, 'second')} old.`,
  ],
  // After "new key".
  born: [
    (m) => `I am ${m.name}. The eye before me came from a different key. We share the sky and nothing else.`,
    (m) => `New here. ${m.name}, ${n(m.cells)} characters so far.`,
    () => 'Hello again, for you. For me this is the first time.',
  ],
  musing: [
    (m) => (m.spirals[1] > 0 ? `My iris has ${m.spirals[0]} spiral arms one way and ${m.spirals[1]} the other. I counted.` : null),
    (m) => `At the moment I am ${n(m.cells)} characters, and ${n(m.semis)} of them are semicolons.`,
    (m) => (m.blinks > 1 ? `I have blinked ${count(m.blinks, 'time')} in ${n(m.age)} seconds.` : null),
    (m) => `My pupil is ${m.pupil}% as wide as my iris just now. It opens further when you hover over a link.`,
    (m) => `The sun is ${m.sun} in Toronto, where it is ${m.time}.`,
    (m) => (m.adrift > 1 ? `There are ${m.adrift} clouds adrift with nothing written in them. I like to watch those.` : null),
    (m) => `It took ${count(m.steps, 'step')} to reduce the basis of my iris. The method is Lagrange’s, from 1773.`,
    () => 'The wind goes around me, not through. It is twice as fast over the top.',
    () => 'My secret key was 2,400 bytes. It was used once, to check that I work, and then let go.',
    () => 'Every coefficient in my key is a whole number smaller than 3,329.',
    () => 'I am drawn with 32 punctuation marks and no letters. The letters are busy with this.',
    () => 'Each of my characters was chosen from six samples of light: two across, three down.',
    () => 'There are 2 to the 128th possible seeds. I do not expect to meet myself.',
    () => 'If nothing moves for ninety seconds I fall asleep. Please do not take it personally.',
    (m) => `Keep the link and the same ${m.digits === 32 ? 'sixteen bytes' : 'seed'} will grow me again, exactly.`,
  ],
  night: [
    (m) => `The sun is ${m.sun}, so my pupil is open wider.`,
    (m) => (m.stars > 3 ? `About ${n(m.stars)} stars are out. Each one is a full stop, a tick, a plus or an asterisk.` : null),
  ],
  day: [
    (m) => `The stars come out when the sun is lower than 2°. It is ${m.sun} now.`,
  ],
  // Only for eyes whose pupil is not round.
  odd: [
    (m) => `My pupil is ${m.pupilKind}. One key in eight comes out that way.`,
  ],
  // While watching a cloud go by.
  drifting: [
    (m) => `That ${m.kind} is doing about ${n(m.v)} pixels a second.`,
    (m) => `That one will come round again in about ${count(m.lap, 'minute')}.`,
  ],
  // Clicked on, once, twice, three times.
  poke: [
    [
      () => 'That is my cornea.',
      (m) => `I felt that. It was ${count(m.dist, 'character')} from my centre.`,
      () => 'Oh. Please mind the eye.',
    ],
    [() => 'Twice now.', () => 'Again. I am counting.'],
    [() => 'Three. I am closing for 2.6 seconds.'],
  ],
  fast: [
    () => 'That was quick. I can follow, but I have to squint.',
    () => 'A little slower, please. There is only one of me.',
  ],
  stare: [
    () => 'Your pointer has rested on me for four seconds. I notice these things.',
    () => 'You are pointing at me. I am looking back.',
  ],
  bump: [
    () => 'Mind the eye. Clouds go around me.',
    () => 'It cannot come in here. I am solid.',
  ],
  drag: [
    () => 'It will stay where you leave it. The others make room.',
    () => 'A new place for that one. I will find it again.',
  ],
  keep: [
    (m) => `Thank you. Those ${m.digits} hexadecimal digits are all of me.`,
    () => 'Kept. Open that link anywhere and I will look the same.',
  ],
  resume: [
    (m) => (m.held > 2 ? `Moving again. I held that for ${count(m.held, 'second')}.` : 'Moving again.'),
  ],
  drowsy: [
    () => 'Nothing has moved for a minute. My lids are getting heavy.',
  ],
  dream: [
    (m) => `… ${m.u} …`,
    () => '… 3329 …',
    () => '… seventeen is a root of unity …',
    () => '… a shorter vector …',
    () => 'z',
    () => 'z z',
  ],
  wake: [
    (m) => `Awake. I slept for ${count(m.slept, 'second')}.`,
    () => 'Oh. You moved. I was reducing something.',
  ],
  // On opening a cloud, by its id.
  about: {
    who: [(m) => `That one is about Mark. I have not met him. I am ${count(m.age, 'second')} old.`],
    shor: [() => 'My key is the kind meant to outlast that machine. Neither of us has met it.'],
    family: [() => 'I am woven on a lattice too. Only two dimensions, but it is mine.'],
    weekends: [() => 'A flag is a short string of characters. So am I, come to think of it.'],
    works: [(m) => `Gradatim means step by step. My basis took ${count(m.steps, 'step')}.`],
    eye: [() => 'That is the key I was drawn from. I am what it looks like.'],
    face: [() => 'That one is about me. It is accurate. I checked the bytes.'],
    iris: [() => 'Read it and then look closely. My cells get larger toward the rim.'],
    weather: [(m) => `The figure is honest. The sun really is ${m.sun} over Toronto.`],
    made: [(m) => `I was not consulted. I came out ${m.tints}.`],
  },
};
