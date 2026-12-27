/** The browser fixture stands in only for the model. The real renderer and asset pipeline make the WAV. */
export const smallBronzeBell = JSON.stringify({
  layers: [
    { source: "impact", gain: .38, frequency: 310, endFrequency: 80, duration: .055, decay: 5 },
    { source: "noise", gain: .56, frequency: 6750, duration: .032, attack: .001, decay: 6 },
    { source: "metal", gain: .59, frequency: 739, pan: -.08, duration: 2.6, decay: 6 },
    { source: "tone", gain: .38, frequency: 742.5, pan: .1, start: .004, attack: .002, duration: 2.8, decay: 4.9 },
    { source: "tone", gain: .19, frequency: 372, start: .006, attack: .01, duration: 2.9, decay: 4.5 },
    { source: "tone", gain: .39, frequency: 1496, start: .002, attack: .002, duration: 1.8, decay: 7 },
    { source: "tone", gain: .12, frequency: 3167, pan: .12, duration: .91, attack: .001, decay: 5 },
    { source: "metal", gain: .13, frequency: 741.5, pan: -.81, start: .042, duration: 1.84, decay: 5 },
    { source: "metal", gain: .08, frequency: 735.2, pan: .77, start: .083, duration: 2.24, decay: 4.5 },
  ],
});
