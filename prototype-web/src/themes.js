// The places a maze can turn into once the hunt starts. Looks only: every theme plays the same.
// hemi: [sky light, ground light, strength], sun: [colour, strength], fog: metres until everything fades out.
export const THEMES = {
  ruins: { name: '숲속 유적', dusk: 0xf1dcb4, zenith: 0x5f9ec4, hemi: [0xe4f0ea, 0x8f8a5c, 1.75], sun: [0xffdfa6, 3.0], fog: 105, top: 0x7c8a4e, chunk: 0xbcae88, far: 0x6d8a72, disc: [0xfff3cf, 9] },
  factory: { name: '버려진 공장', dusk: 0xe8b48c, zenith: 0x53647f, hemi: [0xdfe3ee, 0x8b6f5c, 1.75], sun: [0xffc490, 2.8], fog: 100, top: 0x4b4744, chunk: 0xa65f45, far: 0x6b5a5c, disc: [0xffd2a0, 13] },
  night: { name: '밤의 시장', dusk: 0x4a4a78, zenith: 0x10142e, hemi: [0xccd2f5, 0x857090, 2.5], sun: [0xcdd8ff, 1.7], fog: 95, stars: true, top: 0x2b2c44, chunk: 0x6f7192, far: 0x2a2b4e, disc: [0xf4f1dc, 8] },
  // Only in the maze escape: an underground research site in lockdown. zones: the four sectors, on the walls and on
  // the plan (left-top, right-top, left-bottom, right-bottom); plan: colours and light of the map seen from above.
  site: {
    name: '봉쇄구역', dusk: 0x0b1116, zenith: 0x0b1116, hemi: [0xb4c6d0, 0x59636a, 2.1], sun: [0xbfd2dc, 0.5], fog: 52, top: 0x0d1216, chunk: 0x5d6468, far: 0x0b1116, disc: [0x0b1116, 1],
    zones: [0xe08a3c, 0x39b3c6, 0x8f7be0, 0x6fbf73], torch: [0xfff0d6, 46], plan: { sky: 0x0a0f14, wallTop: 0x1b2732, hemi: 1.5, sun: 1.2, floor: 0x4c5963, side: 0x3c4b57 },
  },
};
const IDS = Object.keys(THEMES).filter((id) => id !== 'site');

/** Themes take turns, starting from a random one. */
export const nextTheme = (last) => IDS[last ? (IDS.indexOf(last) + 1) % IDS.length : Math.floor(Math.random() * IDS.length)];
