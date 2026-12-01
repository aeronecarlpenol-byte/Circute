import { COMPONENT_DEFS, getComponentPins, snapToGrid } from './components.js';
import { routeOrthogonal } from './router.js';

/**
 * Core Circuit Data Model, Undo/Redo History, and Electrical Node Graph Extraction.
 */
export class Circuit {
  constructor(data = null) {
    this.id = data?.id || `ckt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.name = data?.name || 'Untitled Circuit';
    this.components = data?.components ? structuredClone(data.components) : [];
    this.wires = data?.wires ? structuredClone(data.wires) : [];
    this.history = [];
    this.redoStack = [];
    this._counters = {};
    this._syncCounters();
  }

  _syncCounters() {
    this._counters = {};
    for (const c of this.components) {
      const def = COMPONENT_DEFS[c.type];
      if (!def) continue;
      const prefix = def.prefix;
      const match = String(c.label || '').match(new RegExp(`^${prefix}(\\d+)$`));
      const num = match ? parseInt(match[1], 10) : 0;
      this._counters[prefix] = Math.max(this._counters[prefix] || 0, num);
    }
  }

  nextLabel(type) {
    const def = COMPONENT_DEFS[type];
    const prefix = def ? def.prefix : 'X';
    this._counters[prefix] = (this._counters[prefix] || 0) + 1;
    return `${prefix}${this._counters[prefix]}`;
  }

  snapshot() {
    this.history.push(JSON.stringify({
      name: this.name,
      components: this.components,
      wires: this.wires
    }));
    if (this.history.length > 80) this.history.shift();
    this.redoStack = [];
  }

  canUndo() {
    return this.history.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    if (!this.canUndo()) return false;
    this.redoStack.push(JSON.stringify({
      name: this.name,
      components: this.components,
      wires: this.wires
    }));
    const prev = JSON.parse(this.history.pop());
    this.name = prev.name;
    this.components = prev.components;
    this.wires = prev.wires;
    this._syncCounters();
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    this.history.push(JSON.stringify({
      name: this.name,
      components: this.components,
      wires: this.wires
    }));
    const next = JSON.parse(this.redoStack.pop());
    this.name = next.name;
    this.components = next.components;
    this.wires = next.wires;
    this._syncCounters();
    return true;
  }

  addComponent(type, x, y, rotation = 0, props = null, label = null, recordHistory = true) {
    const def = COMPONENT_DEFS[type];
    if (!def) throw new Error(`Unknown component type: ${type}`);
    if (recordHistory) this.snapshot();

    const comp = {
      id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type,
      label: label || (type === 'ground' ? 'GND' : this.nextLabel(type)),
      x: snapToGrid(x),
      y: snapToGrid(y),
      rotation: ((rotation % 360) + 360) % 360,
      props: { ...structuredClone(def.defaultProps), ...(props || {}) }
    };
    this.components.push(comp);

    // If a junction is placed on an existing wire interior, split that wire
    if (type === 'junction') {
      this._splitWiresAtPoint(comp.x, comp.y);
    }
    return comp;
  }

  removeComponent(id, recordHistory = true) {
    const idx = this.components.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    if (recordHistory) this.snapshot();
    this.components.splice(idx, 1);
    return true;
  }

  duplicateComponent(id, recordHistory = true) {
    const src = this.components.find((c) => c.id === id);
    if (!src) return null;
    if (recordHistory) this.snapshot();
    return this.addComponent(
      src.type,
      src.x + 40,
      src.y + 40,
      src.rotation || 0,
      structuredClone(src.props),
      null,
      false
    );
  }

  _updateWiresForPinMove(comp, oldPins, newPins) {
    for (let i = 0; i < oldPins.length; i++) {
      const op = oldPins[i];
      const np = newPins[i];
      if (!np || (op.x === np.x && op.y === np.y)) continue;

      const otherPinAtOld = this.components.some((other) => {
        if (other.id === comp.id) return false;
        return getComponentPins(other).some((p) => p.x === op.x && p.y === op.y);
      });

      if (otherPinAtOld) {
        // Preserve the shared electrical node with a routed bridge to the moved terminal.
        const path = routeOrthogonal(this, op, np);
        if (!path) return false;
        for (let j = 0; j < path.length - 1; j++) this.addWire(path[j].x, path[j].y, path[j + 1].x, path[j + 1].y, false);
      } else {
        const attached = this.wires.filter((w) => (w.x1 === op.x && w.y1 === op.y) || (w.x2 === op.x && w.y2 === op.y));
        for (const wire of attached) {
          const start = wire.x1 === op.x && wire.y1 === op.y ? np : { x: wire.x1, y: wire.y1 };
          const end = wire.x2 === op.x && wire.y2 === op.y ? np : { x: wire.x2, y: wire.y2 };
          const path = routeOrthogonal(this, start, end, { ignoreWireIds: [wire.id] });
          if (!path) return false;
          this.wires = this.wires.filter((item) => item.id !== wire.id);
          for (let j = 0; j < path.length - 1; j++) {
            this.wires.push({ id: j === 0 ? wire.id : `w_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, x1: path[j].x, y1: path[j].y, x2: path[j + 1].x, y2: path[j + 1].y });
          }
        }
      }
    }
    // Remove any zero-length wires created by moving
    this.wires = this.wires.filter((w) => !(w.x1 === w.x2 && w.y1 === w.y2));
    return true;
  }

  moveComponent(id, newX, newY, recordHistory = true) {
    const comp = this.components.find((c) => c.id === id);
    if (!comp) return false;
    const sx = snapToGrid(newX);
    const sy = snapToGrid(newY);
    if (sx === comp.x && sy === comp.y) return false;
    const previous = { x: comp.x, y: comp.y, wires: structuredClone(this.wires) };
    if (recordHistory) this.snapshot();

    const oldPins = getComponentPins(comp);
    comp.x = sx;
    comp.y = sy;
    const newPins = getComponentPins(comp);
    if (this._updateWiresForPinMove(comp, oldPins, newPins)) return true;
    comp.x = previous.x;
    comp.y = previous.y;
    this.wires = previous.wires;
    if (recordHistory) this.history.pop();
    return false;
  }

  rotateComponent(id, recordHistory = true) {
    const comp = this.components.find((c) => c.id === id);
    if (!comp) return false;
    const previous = { rotation: comp.rotation || 0, wires: structuredClone(this.wires) };
    if (recordHistory) this.snapshot();

    const oldPins = getComponentPins(comp);
    comp.rotation = ((comp.rotation || 0) + 90) % 360;
    const newPins = getComponentPins(comp);
    if (this._updateWiresForPinMove(comp, oldPins, newPins)) return true;
    comp.rotation = previous.rotation;
    this.wires = previous.wires;
    if (recordHistory) this.history.pop();
    return false;
  }

  /**
   * Inspect whether placing a component at (x, y, rotation) should insert into an existing wire,
   * place freely, or be rejected as invalid. Does NOT mutate the circuit.
   */
  findWireInsertionCandidate(type, x, y, rotation = 0) {
    const def = COMPONENT_DEFS[type];
    if (!def) return { status: 'invalid', reason: 'Unknown component type.' };

    const sx = snapToGrid(x);
    const sy = snapToGrid(y);
    const rot = ((rotation % 360) + 360) % 360;

    // Prevent placing directly on top of an existing non-junction component
    const overlapping = this.components.find(
      (c) => c.type !== 'junction' && Math.hypot(sx - c.x, sy - c.y) < 30
    );
    if (overlapping) {
      return { status: 'invalid', reason: `Overlaps existing ${overlapping.label}.`, x: sx, y: sy, rotation: rot };
    }

    // Only 2-terminal inline components support wire splitting insertion
    if (def.pins.length !== 2) {
      return { status: 'free', x: sx, y: sy, rotation: rot };
    }

    // Find nearest orthogonal wire within 16px
    let bestWire = null;
    let bestDist = 16;
    for (const w of this.wires) {
      const isHoriz = w.y1 === w.y2;
      const isVert = w.x1 === w.x2;
      if (!isHoriz && !isVert) continue;
      const dist = isHoriz
        ? (x >= Math.min(w.x1, w.x2) - 10 && x <= Math.max(w.x1, w.x2) + 10 ? Math.abs(y - w.y1) : Infinity)
        : (y >= Math.min(w.y1, w.y2) - 10 && y <= Math.max(w.y1, w.y2) + 10 ? Math.abs(x - w.x1) : Infinity);
      if (dist <= bestDist) {
        bestDist = dist;
        bestWire = w;
      }
    }

    if (!bestWire) {
      return { status: 'free', x: sx, y: sy, rotation: rot };
    }

    const isHoriz = bestWire.y1 === bestWire.y2;
    const wMin = isHoriz ? Math.min(bestWire.x1, bestWire.x2) : Math.min(bestWire.y1, bestWire.y2);
    const wMax = isHoriz ? Math.max(bestWire.x1, bestWire.x2) : Math.max(bestWire.y1, bestWire.y2);
    const wireLen = wMax - wMin;

    if (wireLen < 80) {
      return {
        status: 'invalid',
        reason: 'Wire segment is too short for inline insertion (needs ≥ 4 grid units).',
        wire: bestWire,
        x: sx,
        y: sy,
        rotation: rot
      };
    }

    // Determine aligned rotation so pins lie along the wire axis
    let alignedRot = rot;
    const testPins = getComponentPins({ type, x: 0, y: 0, rotation: alignedRot });
    const pinsHoriz = testPins[0].y === testPins[1].y;
    if (isHoriz && !pinsHoriz) {
      alignedRot = (alignedRot + 90) % 360;
    } else if (!isHoriz && pinsHoriz) {
      alignedRot = (alignedRot + 90) % 360;
    }

    // Clamp center along the wire so both pins (at ±40) stay within [wMin, wMax]
    const clampedAxis = Math.max(wMin + 40, Math.min(wMax - 40, isHoriz ? sx : sy));
    const cx = isHoriz ? snapToGrid(clampedAxis) : bestWire.x1;
    const cy = isHoriz ? bestWire.y1 : snapToGrid(clampedAxis);

    const finalPins = getComponentPins({ type, x: cx, y: cy, rotation: alignedRot });
    // Order pins along the wire from wMin -> wMax
    const pMin = isHoriz
      ? (finalPins[0].x <= finalPins[1].x ? finalPins[0] : finalPins[1])
      : (finalPins[0].y <= finalPins[1].y ? finalPins[0] : finalPins[1]);
    const pMax = pMin === finalPins[0] ? finalPins[1] : finalPins[0];

    const startPt = isHoriz ? { x: wMin, y: cy } : { x: cx, y: wMin };
    const endPt = isHoriz ? { x: wMax, y: cy } : { x: cx, y: wMax };

    const splitSegments = [];
    if ((isHoriz ? pMin.x - startPt.x : pMin.y - startPt.y) > 0) {
      splitSegments.push({ x1: startPt.x, y1: startPt.y, x2: pMin.x, y2: pMin.y });
    }
    if ((isHoriz ? endPt.x - pMax.x : endPt.y - pMax.y) > 0) {
      splitSegments.push({ x1: pMax.x, y1: pMax.y, x2: endPt.x, y2: endPt.y });
    }

    return {
      status: 'insert',
      wire: bestWire,
      x: cx,
      y: cy,
      rotation: alignedRot,
      pins: [pMin, pMax],
      splitSegments
    };
  }

  /**
   * Place a component using smart wire detection & splitting.
   */
  placeComponentSmart(type, x, y, rotation = 0, props = null, label = null, recordHistory = true) {
    const candidate = this.findWireInsertionCandidate(type, x, y, rotation);
    if (candidate.status === 'invalid') {
      return { ok: false, reason: candidate.reason };
    }

    if (recordHistory) this.snapshot();

    if (candidate.status === 'insert') {
      this.wires = this.wires.filter((w) => w.id !== candidate.wire.id);
      for (const seg of candidate.splitSegments) {
        this.addWire(seg.x1, seg.y1, seg.x2, seg.y2, false);
      }
      const comp = this.addComponent(type, candidate.x, candidate.y, candidate.rotation, props, label, false);
      return { ok: true, component: comp, insertedOnWire: true };
    }

    const comp = this.addComponent(type, candidate.x, candidate.y, candidate.rotation, props, label, false);
    return { ok: true, component: comp, insertedOnWire: false };
  }

  _isSegmentInsideExistingWire(x1, y1, x2, y2) {
    const isHoriz = y1 === y2;
    const isVert = x1 === x2;
    if (!isHoriz && !isVert) return false;
    const min = isHoriz ? Math.min(x1, x2) : Math.min(y1, y2);
    const max = isHoriz ? Math.max(x1, x2) : Math.max(y1, y2);
    const axis = isHoriz ? y1 : x1;

    for (const w of this.wires) {
      if (isHoriz && w.y1 === w.y2 && w.y1 === axis) {
        const wMin = Math.min(w.x1, w.x2);
        const wMax = Math.max(w.x1, w.x2);
        if (wMin <= min && wMax >= max) return true;
      } else if (isVert && w.x1 === w.x2 && w.x1 === axis) {
        const wMin = Math.min(w.y1, w.y2);
        const wMax = Math.max(w.y1, w.y2);
        if (wMin <= min && wMax >= max) return true;
      }
    }
    return false;
  }

  _segmentsCollinearOverlap(a, b) {
    if (a.y1 === a.y2 && b.y1 === b.y2 && a.y1 === b.y1) {
      const overlap = Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2)) - Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2));
      return overlap > 0;
    }
    if (a.x1 === a.x2 && b.x1 === b.x2 && a.x1 === b.x1) {
      const overlap = Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2)) - Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2));
      return overlap > 0;
    }
    return false;
  }

  addWire(x1, y1, x2, y2, recordHistory = true) {
    const sx1 = snapToGrid(x1);
    const sy1 = snapToGrid(y1);
    const sx2 = snapToGrid(x2);
    const sy2 = snapToGrid(y2);
    if (sx1 === sx2 && sy1 === sy2) return null;
    if (sx1 !== sx2 && sy1 !== sy2) return null;

    // Prevent putting a wire inside an existing wire
    if (this._isSegmentInsideExistingWire(sx1, sy1, sx2, sy2)) {
      return null;
    }

    if (recordHistory) this.snapshot();

    // Split any existing wires if new endpoints land strictly inside them
    this._splitWiresAtPoint(sx1, sy1);
    this._splitWiresAtPoint(sx2, sy2);

    // Also split the new wire if any existing junction or pin lies strictly on it
    const newSegments = this._splitSegmentByExistingPoints(sx1, sy1, sx2, sy2);
    const added = [];
    for (const seg of newSegments) {
      // Avoid duplicate or collinearly overlapping wire
      const dupOrOverlap = this.wires.some(
        (w) =>
          (w.x1 === seg.x1 && w.y1 === seg.y1 && w.x2 === seg.x2 && w.y2 === seg.y2) ||
          (w.x1 === seg.x2 && w.y1 === seg.y2 && w.x2 === seg.x1 && w.y2 === seg.y1) ||
          this._segmentsCollinearOverlap(w, seg)
      );
      if (!dupOrOverlap) {
        const wire = {
          id: `w_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          x1: seg.x1,
          y1: seg.y1,
          x2: seg.x2,
          y2: seg.y2
        };
        this.wires.push(wire);
        added.push(wire);
      }
    }
    return added[0] || null;
  }

  isConnectionPoint(x, y) {
    if (this.components.some((c) => getComponentPins(c).some((p) => p.x === x && p.y === y))) return true;
    return this.wires.some((w) => this._pointOnSegment(x, y, w.x1, w.y1, w.x2, w.y2));
  }

  _pointOnSegment(px, py, x1, y1, x2, y2) {
    if ((x1 === x2 && px !== x1) || (y1 === y2 && py !== y1)) return false;
    return px >= Math.min(x1, x2) && px <= Math.max(x1, x2) && py >= Math.min(y1, y2) && py <= Math.max(y1, y2);
  }

  connectWire(x1, y1, x2, y2) {
    const a = { x: snapToGrid(x1), y: snapToGrid(y1) };
    const b = { x: snapToGrid(x2), y: snapToGrid(y2) };
    if ((a.x === b.x && a.y === b.y) || !this.isConnectionPoint(a.x, a.y) || !this.isConnectionPoint(b.x, b.y)) return false;
    const netlist = this.extractNetlist();
    const nodeAt = (point) => {
      const nodes = new Set();
      for (const comp of this.components) {
        const pin = getComponentPins(comp).find((p) => p.x === point.x && p.y === point.y);
        if (pin) nodes.add(netlist.componentNodes.get(comp.id)?.[pin.id]);
      }
      for (const wire of this.wires) {
        if (this._pointOnSegment(point.x, point.y, wire.x1, wire.y1, wire.x2, wire.y2)) nodes.add(netlist.wireNodes.get(wire.id));
      }
      nodes.delete(undefined);
      return nodes;
    };
    const aNodes = nodeAt(a), bNodes = nodeAt(b);
    if ([...aNodes].some((node) => bNodes.has(node))) return false;
    const points = this.routeWirePath(a, b);
    if (!points || points.length < 2) return false;
    this.snapshot();
    const before = this.wires.length;
    for (let i = 0; i < points.length - 1; i++) this.addWire(points[i].x, points[i].y, points[i + 1].x, points[i + 1].y, false);
    return this.wires.length > before;
  }

  routeWirePath(start, end, options = {}) {
    return routeOrthogonal(this, start, end, options);
  }

  removeWire(id, recordHistory = true) {
    const idx = this.wires.findIndex((w) => w.id === id);
    if (idx === -1) return false;
    if (recordHistory) this.snapshot();
    this.wires.splice(idx, 1);
    return true;
  }

  clear(recordHistory = true) {
    if (recordHistory) this.snapshot();
    this.components = [];
    this.wires = [];
    this._counters = {};
  }

  _pointStrictlyOnSegment(px, py, x1, y1, x2, y2) {
    if ((px === x1 && py === y1) || (px === x2 && py === y2)) return false;
    const cross = (px - x1) * (y2 - y1) - (py - y1) * (x2 - x1);
    if (Math.abs(cross) > 1e-6) return false;
    const dot = (px - x1) * (px - x2) + (py - y1) * (py - y2);
    return dot < 0;
  }

  _splitWiresAtPoint(px, py) {
    const toAdd = [];
    const toRemove = new Set();
    for (const w of this.wires) {
      if (this._pointStrictlyOnSegment(px, py, w.x1, w.y1, w.x2, w.y2)) {
        toRemove.add(w.id);
        toAdd.push(
          { id: `w_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, x1: w.x1, y1: w.y1, x2: px, y2: py },
          { id: `w_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, x1: px, y1: py, x2: w.x2, y2: w.y2 }
        );
      }
    }
    if (toRemove.size > 0) {
      this.wires = this.wires.filter((w) => !toRemove.has(w.id));
      this.wires.push(...toAdd);
    }
  }

  _splitSegmentByExistingPoints(x1, y1, x2, y2) {
    const points = [{ x: x1, y: y1 }, { x: x2, y: y2 }];
    const candidates = [];

    for (const c of this.components) {
      if (c.type === 'junction') {
        candidates.push({ x: c.x, y: c.y });
      } else {
        for (const p of getComponentPins(c)) {
          candidates.push({ x: p.x, y: p.y });
        }
      }
    }
    for (const w of this.wires) {
      candidates.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
    }

    for (const pt of candidates) {
      if (this._pointStrictlyOnSegment(pt.x, pt.y, x1, y1, x2, y2)) {
        if (!points.some((p) => p.x === pt.x && p.y === pt.y)) {
          points.push(pt);
        }
      }
    }

    points.sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
    const segments = [];
    for (let i = 0; i < points.length - 1; i++) {
      segments.push({ x1: points[i].x, y1: points[i].y, x2: points[i + 1].x, y2: points[i + 1].y });
    }
    return segments;
  }

  /**
   * Extract the electrical node graph from actual terminal and wire endpoint connectivity.
   * Crossing wires without a shared endpoint/junction are NOT connected.
   */
  extractNetlist() {
    const parent = new Map();
    const find = (k) => {
      if (!parent.has(k)) parent.set(k, k);
      let root = k;
      while (parent.get(root) !== root) root = parent.get(root);
      let curr = k;
      while (curr !== root) {
        const nxt = parent.get(curr);
        parent.set(curr, root);
        curr = nxt;
      }
      return root;
    };
    const union = (a, b) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent.set(rb, ra);
    };

    const pointKey = (x, y) => `${x},${y}`;
    const pinAttachments = new Map(); // key -> [{ compId, pinId, label }]
    const wireEndpointCounts = new Map(); // key -> count
    const wiresAtPoint = new Map(); // key -> [wireId]

    for (const c of this.components) {
      const pins = getComponentPins(c);
      for (const p of pins) {
        const k = pointKey(p.x, p.y);
        find(k);
        if (!pinAttachments.has(k)) pinAttachments.set(k, []);
        pinAttachments.get(k).push({
          terminalId: `${c.id}:${p.id}`,
          compId: c.id,
          compLabel: c.label,
          compType: c.type,
          pinId: p.id,
          pinLabel: p.label,
          x: p.x,
          y: p.y
        });
      }
    }

    for (const w of this.wires) {
      const k1 = pointKey(w.x1, w.y1);
      const k2 = pointKey(w.x2, w.y2);
      union(k1, k2);
      wireEndpointCounts.set(k1, (wireEndpointCounts.get(k1) || 0) + 1);
      wireEndpointCounts.set(k2, (wireEndpointCounts.get(k2) || 0) + 1);
      if (!wiresAtPoint.has(k1)) wiresAtPoint.set(k1, []);
      if (!wiresAtPoint.has(k2)) wiresAtPoint.set(k2, []);
      wiresAtPoint.get(k1).push(w.id);
      wiresAtPoint.get(k2).push(w.id);
    }

    // Tie all ground pins together to a virtual ground root
    const groundComps = this.components.filter((c) => c.type === 'ground');
    const hasGround = groundComps.length > 0;
    const groundKeys = [];
    for (const g of groundComps) {
      const pins = getComponentPins(g);
      if (pins[0]) groundKeys.push(pointKey(pins[0].x, pins[0].y));
    }
    for (let i = 1; i < groundKeys.length; i++) {
      union(groundKeys[0], groundKeys[i]);
    }
    const groundRoot = hasGround ? find(groundKeys[0]) : null;

    // Assign deterministic node IDs: 0 for ground, 1..N for others
    const rootToNodeId = new Map();
    let nextNodeId = 1;
    if (groundRoot !== null) {
      rootToNodeId.set(groundRoot, 0);
    }

    const getNodeId = (key) => {
      const root = find(key);
      if (!rootToNodeId.has(root)) {
        rootToNodeId.set(root, nextNodeId++);
      }
      return rootToNodeId.get(root);
    };

    // Map component pins to nodeIds, build structured terminal & component records, and detect unconnected terminals
    const componentNodes = new Map(); // compId -> { [pinId]: nodeId }
    const terminals = new Map(); // terminalId -> TerminalRecord
    const componentRecords = new Map(); // compId -> ComponentRecord
    const unconnectedPins = [];

    for (const c of this.components) {
      const pins = getComponentPins(c);
      const map = {};
      const terminalIds = [];
      const nodeIds = [];

      for (const p of pins) {
        const k = pointKey(p.x, p.y);
        const nid = getNodeId(k);
        const terminalId = `${c.id}:${p.id}`;
        const connectedWireIds = [...(wiresAtPoint.get(k) || [])];
        map[p.id] = nid;
        terminalIds.push(terminalId);
        nodeIds.push(nid);

        terminals.set(terminalId, {
          terminalId,
          compId: c.id,
          compLabel: c.label,
          pinId: p.id,
          pinLabel: p.label,
          x: p.x,
          y: p.y,
          connectedWireIds,
          nodeId: nid
        });

        const wireCount = wireEndpointCounts.get(k) || 0;
        const attachedHere = pinAttachments.get(k) || [];
        if (c.type !== 'junction' && wireCount === 0 && attachedHere.length <= 1) {
          unconnectedPins.push({
            terminalId,
            compId: c.id,
            compLabel: c.label,
            pinId: p.id,
            pinLabel: p.label,
            x: p.x,
            y: p.y
          });
        }
      }

      componentNodes.set(c.id, map);
      componentRecords.set(c.id, {
        id: c.id,
        type: c.type,
        label: c.label,
        terminalIds,
        nodeIds,
        params: { ...c.props },
        position: { x: c.x, y: c.y },
        rotation: c.rotation || 0
      });
    }

    // Map wires to nodeIds & build structured wire records
    const wireNodes = new Map();
    const wireRecords = new Map();
    const describeEndpoint = (x, y) => {
      const k = pointKey(x, y);
      const attached = pinAttachments.get(k) || [];
      const term = attached.find((a) => a.compType !== 'junction');
      if (term) return { kind: 'terminal', id: term.terminalId, compId: term.compId, x, y };
      const junc = attached.find((a) => a.compType === 'junction');
      if (junc) return { kind: 'junction', id: junc.compId, x, y };
      if ((wireEndpointCounts.get(k) || 0) >= 2) return { kind: 'junction', id: k, x, y };
      return { kind: 'dangling', id: k, x, y };
    };

    const brokenWires = [];
    for (const w of this.wires) {
      const nid = getNodeId(pointKey(w.x1, w.y1));
      wireNodes.set(w.id, nid);
      const startRef = describeEndpoint(w.x1, w.y1);
      const endRef = describeEndpoint(w.x2, w.y2);
      wireRecords.set(w.id, {
        id: w.id,
        x1: w.x1,
        y1: w.y1,
        x2: w.x2,
        y2: w.y2,
        startRef,
        endRef,
        nodeId: nid
      });
      if (startRef.kind === 'dangling' || endRef.kind === 'dangling') {
        brokenWires.push({ wireId: w.id, startRef, endRef, nodeId: nid });
      }
    }

    // Build node summary objects
    const nodes = new Map(); // nodeId -> { id, label, points: Set, pins: [], wireIds: [] }
    for (const [k, root] of parent.entries()) {
      const nid = getNodeId(k);
      if (!nodes.has(nid)) {
        nodes.set(nid, {
          id: nid,
          label: nid === 0 ? 'GND (0)' : `N${nid}`,
          points: [],
          pins: [],
          wireIds: []
        });
      }
      const [xs, ys] = k.split(',').map(Number);
      nodes.get(nid).points.push({ x: xs, y: ys, key: k });
      if (pinAttachments.has(k)) {
        nodes.get(nid).pins.push(...pinAttachments.get(k));
      }
    }
    for (const w of this.wires) {
      const nid = wireNodes.get(w.id);
      if (nodes.has(nid)) nodes.get(nid).wireIds.push(w.id);
    }

    // Detect explicit junction dots (points with >= 3 wire endpoints or explicit junction components)
    const junctionPoints = [];
    for (const [k, count] of wireEndpointCounts.entries()) {
      const attached = pinAttachments.get(k) || [];
      const hasExplicitJunction = attached.some((a) => a.compType === 'junction');
      if (count >= 3 || (count >= 2 && attached.some((a) => a.compType !== 'junction')) || hasExplicitJunction) {
        const [x, y] = k.split(',').map(Number);
        junctionPoints.push({ x, y, nodeId: getNodeId(k) });
      }
    }

    // Detect invalid explicit junctions (junction components with < 2 connections)
    const invalidJunctions = [];
    for (const c of this.components) {
      if (c.type !== 'junction') continue;
      const k = pointKey(c.x, c.y);
      const wCount = wireEndpointCounts.get(k) || 0;
      const otherPins = (pinAttachments.get(k) || []).filter((a) => a.compId !== c.id).length;
      if (wCount + otherPins < 2) {
        invalidJunctions.push({ compId: c.id, label: c.label, x: c.x, y: c.y });
      }
    }

    // Detect separate electrical networks (connected components where components bridge nodes)
    const netParent = new Map();
    const netFind = (nid) => {
      if (!netParent.has(nid)) netParent.set(nid, nid);
      let r = nid;
      while (netParent.get(r) !== r) r = netParent.get(r);
      let cur = nid;
      while (cur !== r) {
        const nxt = netParent.get(cur);
        netParent.set(cur, r);
        cur = nxt;
      }
      return r;
    };
    const netUnion = (a, b) => {
      const ra = netFind(a);
      const rb = netFind(b);
      if (ra !== rb) netParent.set(rb, ra);
    };

    for (const nid of nodes.keys()) netFind(nid);
    for (const c of this.components) {
      if (c.type === 'junction') continue;
      if (c.type === 'spst_switch' && !c.props.closed) continue;
      const cn = componentNodes.get(c.id);
      if (!cn) continue;
      const vals = Object.values(cn);
      for (let i = 1; i < vals.length; i++) {
        netUnion(vals[0], vals[i]);
      }
    }

    const networkGroups = new Map(); // rootNode -> { id, nodeIds: [], compIds: [] }
    for (const nid of nodes.keys()) {
      const r = netFind(nid);
      if (!networkGroups.has(r)) networkGroups.set(r, { root: r, nodeIds: [], compIds: [] });
      networkGroups.get(r).nodeIds.push(nid);
    }
    const isolatedComponents = [];
    for (const c of this.components) {
      if (c.type === 'ground' || c.type === 'junction') continue;
      const cn = componentNodes.get(c.id);
      const vals = cn ? Object.values(cn) : [];
      if (vals.length > 0) {
        const r = netFind(vals[0]);
        networkGroups.get(r)?.compIds.push(c.id);
      }
      // Isolated if all its terminals are unconnected
      const allUnconnected = vals.length > 0 && getComponentPins(c).every((p) =>
        unconnectedPins.some((u) => u.compId === c.id && u.pinId === p.id)
      );
      if (allUnconnected) {
        isolatedComponents.push({ compId: c.id, label: c.label });
      }
    }
    const networks = Array.from(networkGroups.values()).filter((g) => g.compIds.length > 0 || g.nodeIds.includes(0));

    return {
      hasGround,
      nodeCount: nextNodeId, // includes node 0 if ground exists
      nodes,
      terminals,
      componentNodes,
      componentRecords,
      wireNodes,
      wireRecords,
      unconnectedPins,
      brokenWires,
      invalidJunctions,
      isolatedComponents,
      networks,
      junctionPoints,
      pointKey
    };
  }

  toJSON() {
    return {
      id: this.id,
      name: this.name,
      version: 1,
      components: this.components,
      wires: this.wires
    };
  }
}

