// Independent plaintext oracle for local tests/enumeration; never a live scoring authority.
const INITIAL = { tire: 68, energy: 66, total: 0 };
function action(raw, energy, sector) {
  if (raw === 2) return 2;
  if (raw === 1 && energy >= 34) return 1;
  if (sector % 3 === 2 && raw === 3 && energy >= 38) return 3;
  if (sector % 3 === 2 && raw === 4 && energy >= 18) return 4;
  return 0;
}
function step(s, own, other, sector) {
  const leg = sector % 3, base = [210, 235, 220][leg];
  if (own === 2) return { tire: 100, energy: Math.min(100, s.energy + 12), total: s.total + base + 76 };
  const penalty = 100 - s.tire + (s.tire < 35 ? 36 : 0);
  const delta = own === 1 ? -[45, 30, sector === 5 ? 54 : 40][leg]
    : own === 3 ? (other === 4 ? 8 : -(sector === 5 ? 76 : 62)) : own === 4 ? 10 : 18;
  return { tire: Math.max(0, s.tire - (own === 1 || own === 3 ? 29 : own === 4 ? 15 : 8)),
    energy: own === 0 ? Math.min(100, s.energy + [18, 32, 24][leg]) : s.energy - ({ 1: 34, 3: 38, 4: 18 }[own]),
    total: s.total + base + penalty + delta };
}
function result(a, b) {
  const gap = Math.abs(a.total - b.total);
  return (gap === 0 ? 0 : a.total < b.total ? 1 : 2) + 4 * (gap === 0 ? 0 : gap < 40 ? 1 : gap < 90 ? 2 : 3);
}
function race(pa, pb) {
  let a = { ...INITIAL }, b = { ...INITIAL }; const history = [], actions = [];
  for (let sector = 0; sector < 6; sector++) {
    const aa = action(pa[sector], a.energy, sector), bb = action(pb[sector], b.energy, sector);
    actions.push([aa, bb]);
    [a, b] = [step(a, aa, bb, sector), step(b, bb, aa, sector)];
    if (sector % 2 === 1) history.push(result(a, b));
  }
  return { a, b, history, actions };
}
function plans() {
  let rows = [[]];
  for (let sector = 0; sector < 6; sector++) {
    const choices = sector % 3 === 2 ? [0, 1, 2, 3, 4] : [0, 1, 2];
    rows = rows.flatMap(p => choices.map(c => [...p, c]));
  }
  return rows;
}
const OLD_OPTIONS = [[[1,0],[0,1],[2,1],[1,2]], [[3,0],[4,0],[0,1],[2,1]], [[0,3],[2,4],[0,1],[0,4]]];
const OLD_PLANS = OLD_OPTIONS[0].flatMap(a => OLD_OPTIONS[1].flatMap(b => OLD_OPTIONS[2].map(c => [...a,...b,...c])));
module.exports = { INITIAL, action, step, result, race, plans, OLD_PLANS };
