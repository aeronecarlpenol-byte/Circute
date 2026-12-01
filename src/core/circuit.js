import { COMPONENT_DEFS, getComponentPins, snapToGrid } from './components.js';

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

  addWire(x1, y1, x2, y2, recordHistory = true) {
    const sx1 = snapToGrid(x1);
    const sy1 = snapToGrid(y1);
    const sx2 = snapToGrid(x2);
    const sy2 = snapToGrid(y2);
    if (sx1 === sx2 && sy1 === sy2) return null;

    if (recordHistory) this.snapshot();

    // Split any existing wires if new endpoints land strictly inside them
    this._splitWiresAtPoint(sx1, sy1);
    this._splitWiresAtPoint(sx2, sy2);

    // Also split the new wire if any existing junction or pin lies strictly on it
    const newSegments = this._splitSegmentByExistingPoints(sx1, sy1, sx2, sy2);
    const added = [];
    for (const seg of newSegments) {
      // Avoid duplicate wire
      const dup = this.wires.find(
        (w) =>
          (w.x1 === seg.x1 && w.y1 === seg.y1 && w.x2 === seg.x2 && w.y2 === seg.y2) ||
          (w.x1 === seg.x2 && w.y1 === seg.y2 && w.x2 === seg.x1 && w.y2 === seg.y1)
      );
      if (!dup) {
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

    for (const c of this.components) {
      const pins = getComponentPins(c);
      for (const p of pins) {
        const k = pointKey(p.x, p.y);
        find(k);
        if (!pinAttachments.has(k)) pinAttachments.set(k, []);
        pinAttachments.get(k).push({ compId: c.id, compLabel: c.label, compType: c.type, pinId: p.id, pinLabel: p.label, x: p.x, y: p.y });
      }
    }

    for (const w of this.wires) {
      const k1 = pointKey(w.x1, w.y1);
      const k2 = pointKey(w.x2, w.y2);
      union(k1, k2);
      wireEndpointCounts.set(k1, (wireEndpointCounts.get(k1) || 0) + 1);
      wireEndpointCounts.set(k2, (wireEndpointCounts.get(k2) || 0) + 1);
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

    // Map component pins to nodeIds and detect unconnected terminals
    const componentNodes = new Map(); // compId -> { [pinId]: nodeId }
    const unconnectedPins = [];

    for (const c of this.components) {
      const pins = getComponentPins(c);
      const map = {};
      for (const p of pins) {
        const k = pointKey(p.x, p.y);
        const nid = getNodeId(k);
        map[p.id] = nid;

        const wireCount = wireEndpointCounts.get(k) || 0;
        const attachedHere = pinAttachments.get(k) || [];
        if (c.type !== 'junction' && wireCount === 0 && attachedHere.length <= 1) {
          unconnectedPins.push({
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
    }

    // Map wires to nodeIds
    const wireNodes = new Map();
    for (const w of this.wires) {
      wireNodes.set(w.id, getNodeId(pointKey(w.x1, w.y1)));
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

    return {
      hasGround,
      nodeCount: nextNodeId, // includes node 0 if ground exists
      nodes,
      componentNodes,
      wireNodes,
      unconnectedPins,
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
