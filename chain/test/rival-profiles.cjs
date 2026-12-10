// Authored opening / middle / finish correlations, not a response to the host.
const NAMES = ['Undercut', 'Early service', 'Cover service', 'Alternate charge'];
const PREFIXES = [
  [[1,2,3,2,0], [1,2,1,2,0], [1,2,0,1,2], [1,2,0,0,1]],
  [[2,0,3,1,2], [2,0,4,1,2], [2,0,1,1,2], [2,0,3,2,1]],
  [[1,2,4,2,0], [1,2,4,0,0], [1,2,4,0,2], [1,2,2,0,1]],
  [[1,2,0,1,0], [1,2,1,0,2], [1,2,3,0,0], [1,2,0,2,1]],
];
const FINISHES = [0, 1, 3, 4];
const PLANS = PREFIXES.flatMap(rows => rows.flatMap(prefix => FINISHES.map(last => [...prefix, last])));
const fromDraws = ([style, variation, finish]) => [...PREFIXES[style][variation], FINISHES[finish]];
module.exports = { NAMES, PREFIXES, FINISHES, PLANS, fromDraws };
