import { GRID_SIZE, getComponentPins } from './components.js';

const DIRECTIONS = [
  { dx: GRID_SIZE, dy: 0, id: 0 },
  { dx: -GRID_SIZE, dy: 0, id: 1 },
  { dx: 0, dy: GRID_SIZE, id: 2 },
  { dx: 0, dy: -GRID_SIZE, id: 3 }
];

/** Find a short orthogonal route while avoiding component bodies and wire overlap. */
export function routeOrthogonal(circuit, start, end, { ignoreWireIds = [], clearance = 12, maxVisited = 24000 } = {}) {
  if (start.x === end.x && start.y === end.y) return [start];
  if (start.x % GRID_SIZE || start.y % GRID_SIZE || end.x % GRID_SIZE || end.y % GRID_SIZE) return null;

  const owners = new Set(circuit.components.filter((comp) => getComponentPins(comp).some((pin) =>
    (pin.x === start.x && pin.y === start.y) || (pin.x === end.x && pin.y === end.y)
  )).map((comp) => comp.id));
  const ignored = new Set(ignoreWireIds);
  const wires = circuit.wires.filter((wire) => !ignored.has(wire.id));
  const boxes = circuit.components.filter((comp) => comp.type !== 'junction').map((comp) => {
    const radians = ((comp.rotation || 0) * Math.PI) / 180;
    const c = Math.cos(radians), s = Math.sin(radians);
    const hx = 30 + clearance, hy = 22 + clearance;
    const ex = Math.abs(c) * hx + Math.abs(s) * hy;
    const ey = Math.abs(s) * hx + Math.abs(c) * hy;
    return { comp, minX: comp.x - ex, maxX: comp.x + ex, minY: comp.y - ey, maxY: comp.y + ey, c, s };
  });

  const blocked = (x, y) => {
    if ((x === start.x && y === start.y) || (x === end.x && y === end.y)) return false;
    if (circuit.components.some((comp) => comp.type === 'junction' && comp.x === x && comp.y === y)) return true;
    if (wires.some((wire) => (wire.x1 === x && wire.y1 === y) || (wire.x2 === x && wire.y2 === y))) return true;
    for (const box of boxes) {
      if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) continue;
      const dx = x - box.comp.x, dy = y - box.comp.y;
      const lx = dx * box.c + dy * box.s;
      const ly = -dx * box.s + dy * box.c;
      const pad = owners.has(box.comp.id) ? 0 : clearance;
      if (Math.abs(lx) <= 30 + pad && Math.abs(ly) <= 22 + pad) return true;
    }
    return false;
  };
  const segmentBlocked = (x1, y1, x2, y2) => boxes.some((box) => {
    if (owners.has(box.comp.id) && ((x1 === start.x && y1 === start.y) || (x2 === start.x && y2 === start.y) || (x1 === end.x && y1 === end.y) || (x2 === end.x && y2 === end.y))) return false;
    const pad = owners.has(box.comp.id) ? 0 : clearance;
    const minX = box.comp.x - (Math.abs(box.c) * (30 + pad) + Math.abs(box.s) * (22 + pad));
    const maxX = box.comp.x + (Math.abs(box.c) * (30 + pad) + Math.abs(box.s) * (22 + pad));
    const minY = box.comp.y - (Math.abs(box.s) * (30 + pad) + Math.abs(box.c) * (22 + pad));
    const maxY = box.comp.y + (Math.abs(box.s) * (30 + pad) + Math.abs(box.c) * (22 + pad));
    if (y1 === y2) return y1 >= minY && y1 <= maxY && Math.min(Math.max(x1, x2), maxX) >= Math.max(Math.min(x1, x2), minX);
    return x1 >= minX && x1 <= maxX && Math.min(Math.max(y1, y2), maxY) >= Math.max(Math.min(y1, y2), minY);
  });

  const crossingCost = (x1, y1, x2, y2) => {
    let cost = 0;
    for (const wire of wires) {
      const horizontal = y1 === y2;
      const wHorizontal = wire.y1 === wire.y2;
      if (horizontal === wHorizontal) {
        const sameLine = horizontal ? y1 === wire.y1 : x1 === wire.x1;
        if (!sameLine) continue;
        const a0 = horizontal ? Math.min(x1, x2) : Math.min(y1, y2);
        const a1 = horizontal ? Math.max(x1, x2) : Math.max(y1, y2);
        const b0 = horizontal ? Math.min(wire.x1, wire.x2) : Math.min(wire.y1, wire.y2);
        const b1 = horizontal ? Math.max(wire.x1, wire.x2) : Math.max(wire.y1, wire.y2);
        if (Math.min(a1, b1) - Math.max(a0, b0) > 0) return Infinity;
      } else {
        const hx1 = horizontal ? x1 : wire.x1;
        const hx2 = horizontal ? x2 : wire.x2;
        const hy = horizontal ? y1 : wire.y1;
        const vx = horizontal ? wire.x1 : x1;
        const vy1 = horizontal ? wire.y1 : y1;
        const vy2 = horizontal ? wire.y2 : y2;
        if (vx < Math.min(hx1, hx2) || vx > Math.max(hx1, hx2) || hy < Math.min(vy1, vy2) || hy > Math.max(vy1, vy2)) continue;
        if ((vx === start.x && hy === start.y) || (vx === end.x && hy === end.y)) continue;
        cost += 90;
      }
    }
    return cost;
  };

  const minX = Math.floor((Math.min(start.x, end.x, ...boxes.map((b) => b.minX)) - 200) / GRID_SIZE) * GRID_SIZE;
  const maxX = Math.ceil((Math.max(start.x, end.x, ...boxes.map((b) => b.maxX)) + 200) / GRID_SIZE) * GRID_SIZE;
  const minY = Math.floor((Math.min(start.y, end.y, ...boxes.map((b) => b.minY)) - 200) / GRID_SIZE) * GRID_SIZE;
  const maxY = Math.ceil((Math.max(start.y, end.y, ...boxes.map((b) => b.maxY)) + 200) / GRID_SIZE) * GRID_SIZE;
  const key = (x, y, dir) => `${x},${y},${dir}`;
  const heuristic = (x, y) => Math.abs(end.x - x) + Math.abs(end.y - y);
  const startKey = key(start.x, start.y, -1);
  const scores = new Map([[startKey, 0]]);
  const previous = new Map();
  const open = [{ x: start.x, y: start.y, dir: -1, key: startKey, f: heuristic(start.x, start.y) }];
  const push = (entry) => {
    open.push(entry);
    let i = open.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (open[parent].f <= entry.f) break;
      open[i] = open[parent]; i = parent;
    }
    open[i] = entry;
  };
  const pop = () => {
    const first = open[0], last = open.pop();
    if (open.length && last) {
      let i = 0;
      while (true) {
        let child = i * 2 + 1;
        if (child >= open.length) break;
        if (child + 1 < open.length && open[child + 1].f < open[child].f) child++;
        if (open[child].f >= last.f) break;
        open[i] = open[child]; i = child;
      }
      open[i] = last;
    }
    return first;
  };

  let finish = null, visited = 0;
  while (open.length && visited++ < maxVisited) {
    const current = pop();
    if (current.x === end.x && current.y === end.y) { finish = current.key; break; }
    const currentScore = scores.get(current.key);
    for (const direction of DIRECTIONS) {
      const x = current.x + direction.dx, y = current.y + direction.dy;
      if (x < minX || x > maxX || y < minY || y > maxY || blocked(x, y) || segmentBlocked(current.x, current.y, x, y)) continue;
      const edgeCost = GRID_SIZE + (current.dir !== -1 && current.dir !== direction.id ? 14 : 0) + crossingCost(current.x, current.y, x, y);
      if (!Number.isFinite(edgeCost)) continue;
      const nextKey = key(x, y, direction.id), nextScore = currentScore + edgeCost;
      if (nextScore >= (scores.get(nextKey) ?? Infinity)) continue;
      scores.set(nextKey, nextScore);
      previous.set(nextKey, current.key);
      push({ x, y, dir: direction.id, key: nextKey, f: nextScore + heuristic(x, y) });
    }
  }
  if (!finish) return null;

  const points = [];
  for (let cursor = finish; cursor; cursor = previous.get(cursor)) {
    const [x, y] = cursor.split(',').map(Number);
    points.push({ x, y });
  }
  points.reverse();
  const compact = [];
  for (const point of points) {
    if (compact.length >= 2) {
      const a = compact[compact.length - 2], b = compact[compact.length - 1];
      if ((a.x === b.x && b.x === point.x) || (a.y === b.y && b.y === point.y)) compact.pop();
    }
    compact.push(point);
  }
  return compact;
}

