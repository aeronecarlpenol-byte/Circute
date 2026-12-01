import { getComponentPins, snapToGrid } from '../core/components.js';

/**
 * Handles mouse, touch, wheel, and keyboard interactions on the schematic canvas.
 */
export class EditorInteraction {
  constructor(canvas, renderer, callbacks) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.cb = callbacks;

    this.tool = 'select'; // 'select' | 'wire' | 'pan'
    this.placingType = null;
    this.placingRotation = 0;

    this.selection = null; // { kind: 'component'|'wire'|'node', id }
    this.hover = null;
    this.cursorWorld = null;

    this.draggingComp = null; // { id, offsetX, offsetY, moved }
    this.panning = null; // { startX, startY, vpX, vpY }
    this.wireStart = null; // { x, y }
    this.wireDraft = null; // { x1, y1, x2, y2 }
    this.activePointers = new Map(); // pointerId -> { sx, sy }
    this.pinchState = null;

    this._bindEvents();
  }

  _bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    window.addEventListener('pointermove', (e) => this._onPointerMove(e));
    window.addEventListener('pointerup', (e) => this._onPointerUp(e));
    window.addEventListener('pointercancel', (e) => this._onPointerUp(e));
    this.canvas.addEventListener('wheel', (e) => this._onWheel(e), { passive: false });
    this.canvas.addEventListener('dblclick', (e) => this._onDblClick(e));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // Drag & drop from component library
    this.canvas.addEventListener('dragover', (e) => e.preventDefault());
    this.canvas.addEventListener('drop', (e) => {
      e.preventDefault();
      const type = e.dataTransfer.getData('text/circute-component');
      if (!type) return;
      const rect = this.canvas.getBoundingClientRect();
      const w = this.renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
      this.cb.onPlaceComponent(type, snapToGrid(w.x), snapToGrid(w.y), 0);
    });
  }

  _getCanvasCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = this.renderer.screenToWorld(sx, sy);
    return { sx, sy, wx: world.x, wy: world.y, gx: snapToGrid(world.x), gy: snapToGrid(world.y) };
  }

  _hitTest(wx, wy, isTouch = false) {
    const circuit = this.cb.getCircuit();
    const netlist = this.cb.getNetlist();
    const pinRad = isTouch ? 16 : 10;
    const bodyRad = isTouch ? 34 : 28;
    const wireRad = isTouch ? 14 : 8;

    // 1. Check component pins first (for quick wiring)
    for (const c of circuit.components) {
      if (c.type === 'junction') continue;
      for (const p of getComponentPins(c)) {
        if (Math.hypot(wx - p.x, wy - p.y) <= pinRad) {
          return { kind: 'pin', compId: c.id, pinId: p.id, x: p.x, y: p.y };
        }
      }
    }

    // 2. Check component bodies
    for (let i = circuit.components.length - 1; i >= 0; i--) {
      const c = circuit.components[i];
      const rad = c.type === 'junction' ? (isTouch ? 16 : 10) : bodyRad;
      if (Math.hypot(wx - c.x, wy - c.y) <= rad) {
        return { kind: 'component', id: c.id };
      }
    }

    // 3. Check wires
    for (const w of circuit.wires) {
      const dist = pointToSegmentDist(wx, wy, w.x1, w.y1, w.x2, w.y2);
      if (dist <= wireRad) {
        return { kind: 'wire', id: w.id, nodeId: netlist?.wireNodes.get(w.id) };
      }
    }

    return null;
  }

  _onPointerDown(e) {
    const { sx, sy, wx, wy, gx, gy } = this._getCanvasCoords(e);
    this.activePointers.set(e.pointerId, { sx, sy });

    // Two-finger touch -> Pinch zoom & two-finger pan; cancel accidental single-finger drag/wire
    if (this.activePointers.size === 2) {
      this.draggingComp = null;
      this.wireStart = null;
      this.wireDraft = null;
      this.wireDragging = false;
      this.panning = null;
      const pts = Array.from(this.activePointers.values());
      this.pinchState = {
        dist: Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy),
        midX: (pts[0].sx + pts[1].sx) / 2,
        midY: (pts[0].sy + pts[1].sy) / 2,
        zoom: this.renderer.viewport.zoom,
        vpX: this.renderer.viewport.x,
        vpY: this.renderer.viewport.y
      };
      return;
    }

    // Middle mouse or right mouse or Pan tool -> Pan
    if (e.button === 1 || e.button === 2 || this.tool === 'pan') {
      this.panning = {
        startX: sx,
        startY: sy,
        vpX: this.renderer.viewport.x,
        vpY: this.renderer.viewport.y
      };
      return;
    }

    // Placing mode
    if (this.placingType) {
      this.cb.onPlaceComponent(this.placingType, gx, gy, this.placingRotation);
      return;
    }

    const hit = this._hitTest(wx, wy, e.pointerType === 'touch');

    // Wire tool or clicking a pin to start a wire
    if (this.tool === 'wire' || (this.tool === 'select' && hit?.kind === 'pin')) {
      const startX = hit?.kind === 'pin' ? hit.x : gx;
      const startY = hit?.kind === 'pin' ? hit.y : gy;
      if (!this.wireStart) {
        this.wireStart = { x: startX, y: startY };
        this.wireDraft = { x1: startX, y1: startY, x2: startX, y2: startY };
        this.wireDragging = true;
      } else {
        this._commitWire(this.wireStart.x, this.wireStart.y, startX, startY);
        this.wireStart = null;
        this.wireDraft = null;
        this.wireDragging = false;
      }
      this.cb.onStateChange();
      return;
    }

    // Select tool
    if (hit?.kind === 'component') {
      this.selection = { kind: 'component', id: hit.id };
      const comp = this.cb.getCircuit().components.find((c) => c.id === hit.id);
      if (comp) {
        this.draggingComp = {
          id: comp.id,
          offsetX: comp.x - wx,
          offsetY: comp.y - wy,
          origX: comp.x,
          origY: comp.y,
          moved: false
        };
      }
    } else if (hit?.kind === 'wire') {
      // Shift+click wire selects the whole electrical node; normal click selects the wire
      if (e.shiftKey && hit.nodeId !== undefined) {
        this.selection = { kind: 'node', id: hit.nodeId };
      } else {
        this.selection = { kind: 'wire', id: hit.id };
      }
    } else {
      this.selection = null;
    }

    this.cb.onSelectionChange(this.selection);
  }

  _onPointerMove(e) {
    const { sx, sy, wx, wy, gx, gy } = this._getCanvasCoords(e);
    this.cursorWorld = { x: gx, y: gy };
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { sx, sy });
    }

    // Two-finger pinch zoom & pan
    if (this.activePointers.size === 2 && this.pinchState) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[1].sx - pts[0].sx, pts[1].sy - pts[0].sy);
      const midX = (pts[0].sx + pts[1].sx) / 2;
      const midY = (pts[0].sy + pts[1].sy) / 2;
      const scale = dist / Math.max(10, this.pinchState.dist);
      const newZoom = Math.min(3.0, Math.max(0.25, this.pinchState.zoom * scale));
      const ratio = newZoom / this.pinchState.zoom;

      this.renderer.viewport.zoom = newZoom;
      this.renderer.viewport.x = midX - (this.pinchState.midX - this.pinchState.vpX) * ratio;
      this.renderer.viewport.y = midY - (this.pinchState.midY - this.pinchState.vpY) * ratio;
      this.cb.onZoomChange(newZoom);
      return;
    }

    if (this.panning) {
      this.renderer.viewport.x = this.panning.vpX + (sx - this.panning.startX);
      this.renderer.viewport.y = this.panning.vpY + (sy - this.panning.startY);
      return;
    }

    if (this.draggingComp) {
      const circuit = this.cb.getCircuit();
      const comp = circuit.components.find((c) => c.id === this.draggingComp.id);
      if (comp) {
        const nx = snapToGrid(wx + this.draggingComp.offsetX);
        const ny = snapToGrid(wy + this.draggingComp.offsetY);
        if (nx !== comp.x || ny !== comp.y) {
          if (!this.draggingComp.moved) {
            circuit.snapshot();
            this.draggingComp.moved = true;
          }
          circuit.moveComponent(comp.id, nx, ny, false);
          this.cb.onCircuitMutated(false);
        }
      }
      return;
    }

    if (this.wireStart) {
      const pinSnap = this._findNearestPin(wx, wy, 14);
      const endX = pinSnap ? pinSnap.x : gx;
      const endY = pinSnap ? pinSnap.y : gy;
      this.wireDraft = { x1: this.wireStart.x, y1: this.wireStart.y, x2: endX, y2: endY };
      this.hover = pinSnap || null;
      return;
    }

    this.hover = this._hitTest(wx, wy);
  }

  _findNearestPin(wx, wy, radius = 14) {
    const circuit = this.cb.getCircuit();
    let best = null;
    let bestDist = radius;
    for (const c of circuit.components) {
      if (c.type === 'junction') continue;
      for (const p of getComponentPins(c)) {
        const d = Math.hypot(wx - p.x, wy - p.y);
        if (d <= bestDist) {
          bestDist = d;
          best = { kind: 'pin', compId: c.id, pinId: p.id, x: p.x, y: p.y };
        }
      }
    }
    return best;
  }

  _onPointerUp(e) {
    if (e) this.activePointers.delete(e.pointerId);
    if (this.activePointers.size < 2) {
      this.pinchState = null;
    }
    this.panning = null;
    if (this.wireDragging && this.wireStart && this.wireDraft) {
      if (this.wireDraft.x2 !== this.wireStart.x || this.wireDraft.y2 !== this.wireStart.y) {
        this._commitWire(this.wireStart.x, this.wireStart.y, this.wireDraft.x2, this.wireDraft.y2);
        this.wireStart = null;
        this.wireDraft = null;
      }
      this.wireDragging = false;
    }
    if (this.draggingComp) {
      if (this.draggingComp.moved) {
        this.cb.onCircuitMutated(true);
      }
      this.draggingComp = null;
    }
  }

  _onDblClick(e) {
    const { wx, wy } = this._getCanvasCoords(e);
    const hit = this._hitTest(wx, wy);
    if (hit?.kind === 'component') {
      const comp = this.cb.getCircuit().components.find((c) => c.id === hit.id);
      if (comp && comp.type === 'spst_switch') {
        this.cb.getCircuit().snapshot();
        comp.props.closed = !comp.props.closed;
        this.cb.onCircuitMutated(true);
      } else if (comp && comp.type === 'spdt_switch') {
        this.cb.getCircuit().snapshot();
        comp.props.position = (comp.props.position || 'A') === 'A' ? 'B' : 'A';
        this.cb.onCircuitMutated(true);
      }
    } else if (hit?.kind === 'wire' && hit.nodeId !== undefined) {
      this.selection = { kind: 'node', id: hit.nodeId };
      this.cb.onSelectionChange(this.selection);
    }
  }

  _onWheel(e) {
    e.preventDefault();
    const { sx, sy } = this._getCanvasCoords(e);
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    this.zoomAt(sx, sy, factor);
  }

  zoomAt(sx, sy, factor) {
    const oldZoom = this.renderer.viewport.zoom;
    const newZoom = Math.min(3.0, Math.max(0.25, oldZoom * factor));
    const ratio = newZoom / oldZoom;
    this.renderer.viewport.x = sx - (sx - this.renderer.viewport.x) * ratio;
    this.renderer.viewport.y = sy - (sy - this.renderer.viewport.y) * ratio;
    this.renderer.viewport.zoom = newZoom;
    this.cb.onZoomChange(newZoom);
  }

  _commitWire(x1, y1, x2, y2) {
    if (x1 === x2 && y1 === y2) return;
    const circuit = this.cb.getCircuit();
    if (x1 === x2 || y1 === y2) {
      circuit.addWire(x1, y1, x2, y2, true);
    } else {
      // Orthogonal L-route: horizontal then vertical
      circuit.snapshot();
      circuit.addWire(x1, y1, x2, y1, false);
      circuit.addWire(x2, y1, x2, y2, false);
    }
    this.cb.onCircuitMutated(true);
  }
}

function pointToSegmentDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
