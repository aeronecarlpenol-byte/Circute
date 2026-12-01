import { GRID_SIZE, COMPONENT_DEFS, getComponentPins } from '../core/components.js';
import { formatValue } from '../core/units.js';

/**
 * High-DPI Canvas Schematic & Live Measurement Renderer for Circute.
 */
export class SchematicRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.viewport = { x: 0, y: 0, zoom: 1 };
    this.animPhase = 0;
    this._lastWidth = 0;
    this._lastHeight = 0;
    this._lastDpr = 0;
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.max(1, Math.floor(rect.width * dpr));
    const targetH = Math.max(1, Math.floor(rect.height * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH || this._lastDpr !== dpr) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
      this._lastWidth = rect.width;
      this._lastHeight = rect.height;
      this._lastDpr = dpr;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { width: rect.width, height: rect.height };
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.viewport.x) / this.viewport.zoom,
      y: (sy - this.viewport.y) / this.viewport.zoom
    };
  }

  worldToScreen(wx, wy) {
    return {
      x: wx * this.viewport.zoom + this.viewport.x,
      y: wy * this.viewport.zoom + this.viewport.y
    };
  }

  centerView(circuit) {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    if (!circuit || circuit.components.length === 0) {
      this.viewport.x = rect.width / 2;
      this.viewport.y = rect.height / 2;
      this.viewport.zoom = 1;
      return;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const c of circuit.components) {
      minX = Math.min(minX, c.x - 60);
      maxX = Math.max(maxX, c.x + 60);
      minY = Math.min(minY, c.y - 60);
      maxY = Math.max(maxY, c.y + 60);
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const spanX = Math.max(200, maxX - minX + 120);
    const spanY = Math.max(200, maxY - minY + 120);
    const zoom = Math.min(1.5, Math.max(0.45, Math.min(rect.width / spanX, rect.height / spanY)));
    this.viewport.zoom = zoom;
    this.viewport.x = rect.width / 2 - cx * zoom;
    this.viewport.y = rect.height / 2 - cy * zoom;
  }

  render(state) {
    const {
      circuit,
      solution,
      selection,
      hover,
      wireDraft,
      placingType,
      placingRotation,
      cursorWorld,
      overlays,
      dtAnim = 0.016
    } = state;

    const { width, height } = this.resize();
    const ctx = this.ctx;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#0a0f18';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(this.viewport.x, this.viewport.y);
    ctx.scale(this.viewport.zoom, this.viewport.zoom);

    this._drawGrid(ctx, width, height);

    const netlist = solution?.netlist || circuit.extractNetlist();
    const unconnectedSet = new Set(netlist.unconnectedPins.map((p) => `${p.compId}:${p.pinId}`));

    // Draw wires
    const brokenWireSet = new Set((netlist.brokenWires || []).map((b) => b.wireId));
    for (const w of circuit.wires) {
      const isSelected = selection?.kind === 'wire' && selection.id === w.id;
      const isHovered = hover?.kind === 'wire' && hover.id === w.id;
      const isBroken = brokenWireSet.has(w.id);
      const wireNodeId = netlist.wireNodes.get(w.id);
      const isNodeSelected = selection?.kind === 'node' && selection.id === wireNodeId;

      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.lineWidth = isSelected || isNodeSelected ? 3 : isHovered ? 2.5 : 1.8;
      ctx.setLineDash(isBroken ? [4, 3] : []);
      ctx.strokeStyle = isSelected || isNodeSelected
        ? '#3b82f6'
        : isBroken
          ? '#f59e0b'
          : isHovered
            ? '#60a5fa'
            : '#cbd5e1';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Draw current flow animation on wires
    if (overlays.flow && solution?.valid) {
      this.animPhase = (this.animPhase + dtAnim) % 1000;
      this._drawWireCurrentFlow(ctx, circuit.wires, solution.wireCurrents);
    }

    // Draw junction dots (only where wires actually connect, never on crossing wires)
    for (const jp of netlist.junctionPoints) {
      ctx.beginPath();
      ctx.arc(jp.x, jp.y, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = '#f1f5f9';
      ctx.fill();
    }

    // Draw wire draft (orthogonal L-route preview)
    if (wireDraft) {
      ctx.beginPath();
      const route = wireDraft.points?.length ? wireDraft.points : [{ x: wireDraft.x1, y: wireDraft.y1 }, { x: wireDraft.x2, y: wireDraft.y2 }];
      ctx.moveTo(route[0].x, route[0].y);
      for (let i = 1; i < route.length; i++) ctx.lineTo(route[i].x, route[i].y);
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = wireDraft.valid ? '#10b981' : '#ef4444';
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(wireDraft.x2, wireDraft.y2, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = wireDraft.valid ? '#10b981' : '#ef4444';
      ctx.fill();
      if (hover && ['pin', 'junction', 'wire'].includes(hover.kind)) {
        ctx.beginPath();
        ctx.arc(wireDraft.x2, wireDraft.y2, 8, 0, Math.PI * 2);
        ctx.lineWidth = 1.8;
        ctx.strokeStyle = '#f8fafc';
        ctx.stroke();
      }
    }

    // Draw components
    for (const c of circuit.components) {
      const isSelected = selection?.kind === 'component' && selection.id === c.id;
      const isHovered = hover?.kind === 'component' && hover.id === c.id;
      const meas = solution?.valid ? solution.measurements.get(c.id) : null;

      this._drawComponent(ctx, c, { isSelected, isHovered, meas, overlays });
      this._drawComponentPins(ctx, c, unconnectedSet, hover);
      this._drawComponentLabels(ctx, c, meas, overlays);
    }

    // Draw node voltage badges
    if (overlays.nodes && solution?.valid) {
      this._drawNodeBadges(ctx, netlist, solution.nodeVoltages, selection);
    }

    // Draw smart placement ghost & wire insertion preview
    if (placingType && cursorWorld) {
      const candidate = circuit.findWireInsertionCandidate(placingType, cursorWorld.x, cursorWorld.y, placingRotation || 0);
      ctx.save();

      if (candidate.status === 'insert') {
        // Highlight target wire & preview split segments
        ctx.beginPath();
        ctx.moveTo(candidate.wire.x1, candidate.wire.y1);
        ctx.lineTo(candidate.wire.x2, candidate.wire.y2);
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(59, 130, 246, 0.25)';
        ctx.stroke();

        ctx.beginPath();
        for (const seg of candidate.splitSegments) {
          ctx.moveTo(seg.x1, seg.y1);
          ctx.lineTo(seg.x2, seg.y2);
        }
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = '#10b981';
        ctx.stroke();

        // Connection point rings at aligned terminals
        for (const pt of candidate.pins) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = '#10b981';
          ctx.fill();
        }
      } else if (candidate.status === 'invalid') {
        ctx.font = '600 11px Inter, sans-serif';
        ctx.fillStyle = '#ef4444';
        ctx.textAlign = 'center';
        ctx.fillText(candidate.reason, candidate.x, candidate.y - 32);
      }

      ctx.globalAlpha = candidate.status === 'invalid' ? 0.35 : 0.65;
      const ghost = {
        id: 'ghost',
        type: placingType,
        label: COMPONENT_DEFS[placingType]?.prefix || '',
        x: candidate.x,
        y: candidate.y,
        rotation: candidate.rotation ?? (placingRotation || 0),
        props: COMPONENT_DEFS[placingType]?.defaultProps || {}
      };
      this._drawComponent(ctx, ghost, { isSelected: candidate.status !== 'invalid', isHovered: true, meas: null, overlays: {} });
      ctx.restore();
    }

    ctx.restore();
  }

  _drawGrid(ctx, width, height) {
    const tl = this.screenToWorld(0, 0);
    const br = this.screenToWorld(width, height);
    const startX = Math.floor(tl.x / GRID_SIZE) * GRID_SIZE;
    const endX = Math.ceil(br.x / GRID_SIZE) * GRID_SIZE;
    const startY = Math.floor(tl.y / GRID_SIZE) * GRID_SIZE;
    const endY = Math.ceil(br.y / GRID_SIZE) * GRID_SIZE;

    // Major grid lines every 5 steps (100px)
    ctx.strokeStyle = 'rgba(30, 41, 59, 0.5)';
    ctx.lineWidth = 1 / this.viewport.zoom;
    ctx.beginPath();
    for (let x = startX; x <= endX; x += GRID_SIZE) {
      if (x % (GRID_SIZE * 5) === 0) {
        ctx.moveTo(x, startY);
        ctx.lineTo(x, endY);
      }
    }
    for (let y = startY; y <= endY; y += GRID_SIZE) {
      if (y % (GRID_SIZE * 5) === 0) {
        ctx.moveTo(startX, y);
        ctx.lineTo(endX, y);
      }
    }
    ctx.stroke();

    // Minor grid dots
    if (this.viewport.zoom >= 0.6) {
      ctx.fillStyle = 'rgba(100, 116, 139, 0.28)';
      for (let x = startX; x <= endX; x += GRID_SIZE) {
        for (let y = startY; y <= endY; y += GRID_SIZE) {
          ctx.fillRect(x - 0.75, y - 0.75, 1.5, 1.5);
        }
      }
    }
  }

  _drawWireCurrentFlow(ctx, wires, wireCurrents) {
    if (!wireCurrents) return;
    for (const w of wires) {
      const wc = wireCurrents.get(w.id);
      if (!wc || Math.abs(wc.current) < 1e-9) continue;

      const absI = Math.abs(wc.current);
      const dir = wc.current >= 0 ? 1 : -1;
      const xStart = dir > 0 ? wc.fromX : wc.toX;
      const yStart = dir > 0 ? wc.fromY : wc.toY;
      const xEnd = dir > 0 ? wc.toX : wc.fromX;
      const yEnd = dir > 0 ? wc.toY : wc.fromY;

      const dx = xEnd - xStart;
      const dy = yEnd - yStart;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;

      // Speed proportional to log(1 + |I|) for readable visualization across µA to A
      const speed = 28 + 38 * Math.min(4, Math.log10(1 + absI * 1000));
      const spacing = 26;
      const offset = (this.animPhase * speed) % spacing;

      ctx.fillStyle = '#f59e0b';
      for (let d = offset; d < len; d += spacing) {
        const t = d / len;
        const px = xStart + dx * t;
        const py = yStart + dy * t;
        ctx.beginPath();
        ctx.arc(px, py, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _drawComponent(ctx, comp, { isSelected, isHovered, meas }) {
    ctx.save();
    ctx.translate(comp.x, comp.y);
    ctx.rotate(((comp.rotation || 0) * Math.PI) / 180);

    if (isSelected) {
      ctx.strokeStyle = '#60a5fa';
      ctx.fillStyle = 'rgba(59, 130, 246, 0.1)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.roundRect(-36, -24, 72, 48, 6);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const stroke = isSelected ? '#60a5fa' : isHovered ? '#93c5fd' : '#f1f5f9';
    ctx.strokeStyle = stroke;
    ctx.fillStyle = stroke;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    switch (comp.type) {
      case 'resistor':
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-24, 0);
        ctx.lineTo(-20, -8);
        ctx.lineTo(-12, 8);
        ctx.lineTo(-4, -8);
        ctx.lineTo(4, 8);
        ctx.lineTo(12, -8);
        ctx.lineTo(20, 8);
        ctx.lineTo(24, 0);
        ctx.lineTo(40, 0);
        ctx.stroke();
        break;

      case 'spdt_switch': {
        const posA = (comp.props.position || 'A') === 'A';
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-14, 0);
        ctx.moveTo(14, -20);
        ctx.lineTo(40, -20);
        ctx.moveTo(14, 20);
        ctx.lineTo(40, 20);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-14, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(14, -20, 2.5, 0, Math.PI * 2);
        ctx.arc(14, 20, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, posA ? -20 : 20);
        ctx.stroke();
        break;
      }

      case 'potentiometer':
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-24, 0);
        ctx.lineTo(-20, -8);
        ctx.lineTo(-12, 8);
        ctx.lineTo(-4, -8);
        ctx.lineTo(4, 8);
        ctx.lineTo(12, -8);
        ctx.lineTo(20, 8);
        ctx.lineTo(24, 0);
        ctx.lineTo(40, 0);
        ctx.stroke();
        // Wiper arrow
        ctx.beginPath();
        ctx.moveTo(0, -40);
        ctx.lineTo(0, -11);
        ctx.moveTo(-4, -16);
        ctx.lineTo(0, -10);
        ctx.lineTo(4, -16);
        ctx.stroke();
        break;

      case 'spdt_switch': {
        const posA = (comp.props.position || 'A') === 'A';
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-14, 0);
        ctx.moveTo(14, -20);
        ctx.lineTo(40, -20);
        ctx.moveTo(14, 20);
        ctx.lineTo(40, 20);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-14, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(14, -20, 2.5, 0, Math.PI * 2);
        ctx.arc(14, 20, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, posA ? -20 : 20);
        ctx.stroke();
        break;
      }

      case 'capacitor':
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-5, 0);
        ctx.moveTo(-5, -13);
        ctx.lineTo(-5, 13);
        ctx.moveTo(5, -13);
        ctx.lineTo(5, 13);
        ctx.moveTo(5, 0);
        ctx.lineTo(40, 0);
        ctx.stroke();
        break;

      case 'spdt_switch': {
        const posA = (comp.props.position || 'A') === 'A';
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-14, 0);
        ctx.moveTo(14, -20);
        ctx.lineTo(40, -20);
        ctx.moveTo(14, 20);
        ctx.lineTo(40, 20);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-14, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(14, -20, 2.5, 0, Math.PI * 2);
        ctx.arc(14, 20, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, posA ? -20 : 20);
        ctx.stroke();
        break;
      }

      case 'inductor':
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-24, 0);
        for (let i = 0; i < 4; i++) {
          ctx.arc(-18 + i * 12, 0, 6, Math.PI, 0, false);
        }
        ctx.lineTo(40, 0);
        ctx.stroke();
        break;

      case 'spdt_switch': {
        const posA = (comp.props.position || 'A') === 'A';
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-14, 0);
        ctx.moveTo(14, -20);
        ctx.lineTo(40, -20);
        ctx.moveTo(14, 20);
        ctx.lineTo(40, 20);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-14, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(14, -20, 2.5, 0, Math.PI * 2);
        ctx.arc(14, 20, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, posA ? -20 : 20);
        ctx.stroke();
        break;
      }

      case 'dc_voltage':
      case 'ac_voltage':
      case 'pulse_voltage':
        ctx.beginPath();
        ctx.moveTo(0, -40);
        ctx.lineTo(0, -18);
        ctx.moveTo(0, 18);
        ctx.lineTo(0, 40);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.stroke();
        if (comp.type === 'dc_voltage') {
          // + and - inside circle
          ctx.beginPath();
          ctx.moveTo(-4, -8);
          ctx.lineTo(4, -8);
          ctx.moveTo(0, -12);
          ctx.lineTo(0, -4);
          ctx.moveTo(-4, 8);
          ctx.lineTo(4, 8);
          ctx.stroke();
        } else if (comp.type === 'ac_voltage') {
          ctx.beginPath();
          ctx.moveTo(-9, 0);
          ctx.bezierCurveTo(-5, -9, -1, -9, 0, 0);
          ctx.bezierCurveTo(1, 9, 5, 9, 9, 0);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(-9, 4);
          ctx.lineTo(-5, 4);
          ctx.lineTo(-5, -5);
          ctx.lineTo(3, -5);
          ctx.lineTo(3, 4);
          ctx.lineTo(9, 4);
          ctx.stroke();
        }
        break;

      case 'dc_current':
        ctx.beginPath();
        ctx.moveTo(0, -40);
        ctx.lineTo(0, -18);
        ctx.moveTo(0, 18);
        ctx.lineTo(0, 40);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.stroke();
        // Arrow pointing up (neg -> pos)
        ctx.beginPath();
        ctx.moveTo(0, 10);
        ctx.lineTo(0, -10);
        ctx.moveTo(-5, -4);
        ctx.lineTo(0, -10);
        ctx.lineTo(5, -4);
        ctx.stroke();
        break;

      case 'spdt_switch': {
        const posA = (comp.props.position || 'A') === 'A';
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-14, 0);
        ctx.moveTo(14, -20);
        ctx.lineTo(40, -20);
        ctx.moveTo(14, 20);
        ctx.lineTo(40, 20);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-14, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(14, -20, 2.5, 0, Math.PI * 2);
        ctx.arc(14, 20, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, posA ? -20 : 20);
        ctx.stroke();
        break;
      }

      case 'vcvs':
      case 'vccs':
        // Diamond
        ctx.beginPath();
        ctx.moveTo(15, -20);
        ctx.lineTo(33, 0);
        ctx.lineTo(15, 20);
        ctx.lineTo(-3, 0);
        ctx.closePath();
        ctx.stroke();
        // Output leads
        ctx.beginPath();
        ctx.moveTo(15, -20);
        ctx.lineTo(40, -20);
        ctx.moveTo(15, 20);
        ctx.lineTo(40, 20);
        // Control leads
        ctx.moveTo(-40, -20);
        ctx.lineTo(-15, -20);
        ctx.moveTo(-40, 20);
        ctx.lineTo(-15, 20);
        ctx.stroke();
        ctx.font = '10px monospace';
        ctx.fillText(comp.type === 'vcvs' ? '±' : '↑', 11, 4);
        break;

      case 'spst_switch':
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-14, 0);
        ctx.moveTo(14, 0);
        ctx.lineTo(40, 0);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-14, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(14, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        if (comp.props.closed) {
          ctx.lineTo(14, 0);
        } else {
          ctx.lineTo(11, -13);
        }
        ctx.stroke();
        break;

      case 'spdt_switch': {
        const posA = (comp.props.position || 'A') === 'A';
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-14, 0);
        ctx.moveTo(14, -20);
        ctx.lineTo(40, -20);
        ctx.moveTo(14, 20);
        ctx.lineTo(40, 20);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-14, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(14, -20, 2.5, 0, Math.PI * 2);
        ctx.arc(14, 20, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, posA ? -20 : 20);
        ctx.stroke();
        break;
      }

      case 'diode':
      case 'led':
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-8, 0);
        ctx.moveTo(8, 0);
        ctx.lineTo(40, 0);
        ctx.stroke();
        // Triangle
        ctx.beginPath();
        ctx.moveTo(-8, -10);
        ctx.lineTo(-8, 10);
        ctx.lineTo(8, 0);
        ctx.closePath();
        if (comp.type === 'led' && meas?.conducting) {
          ctx.fillStyle = comp.props.color || '#3b82f6';
          ctx.fill();
        }
        ctx.stroke();
        // Cathode bar
        ctx.beginPath();
        ctx.moveTo(8, -10);
        ctx.lineTo(8, 10);
        ctx.stroke();
        if (comp.type === 'led') {
          ctx.beginPath();
          ctx.moveTo(2, -13);
          ctx.lineTo(8, -19);
          ctx.moveTo(9, -11);
          ctx.lineTo(15, -17);
          ctx.stroke();
        }
        break;

      case 'ground':
        ctx.beginPath();
        ctx.moveTo(0, -20);
        ctx.lineTo(0, 0);
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, 0);
        ctx.moveTo(-9, 5);
        ctx.lineTo(9, 5);
        ctx.moveTo(-4, 10);
        ctx.lineTo(4, 10);
        ctx.stroke();
        break;

      case 'spdt_switch': {
        const posA = (comp.props.position || 'A') === 'A';
        ctx.beginPath();
        ctx.moveTo(-40, 0);
        ctx.lineTo(-14, 0);
        ctx.moveTo(14, -20);
        ctx.lineTo(40, -20);
        ctx.moveTo(14, 20);
        ctx.lineTo(40, 20);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(-14, 0, 2.5, 0, Math.PI * 2);
        ctx.arc(14, -20, 2.5, 0, Math.PI * 2);
        ctx.arc(14, 20, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-14, 0);
        ctx.lineTo(14, posA ? -20 : 20);
        ctx.stroke();
        break;
      }

      case 'junction':
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();
        break;
    }

    ctx.restore();
  }

  _drawComponentPins(ctx, comp, unconnectedSet, hover) {
    if (comp.type === 'junction') return;
    const pins = getComponentPins(comp);
    for (const p of pins) {
      const isUnconnected = unconnectedSet.has(`${comp.id}:${p.id}`);
      const isPinHovered = hover?.kind === 'pin' && hover.x === p.x && hover.y === p.y;

      if (isPinHovered) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      } else if (isUnconnected) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = '#0a0f18';
        ctx.fill();
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }
  }

  _drawComponentLabels(ctx, comp, meas, overlays) {
    if (comp.type === 'ground' || comp.type === 'junction') return;

    ctx.save();
    ctx.font = '600 11px Inter, sans-serif';
    ctx.textAlign = 'center';

    const rot = ((comp.rotation || 0) % 360 + 360) % 360;
    const isVertical = rot === 90 || rot === 270 || ['dc_voltage', 'dc_current', 'ac_voltage', 'pulse_voltage'].includes(comp.type);

    const lx = isVertical ? comp.x + 28 : comp.x;
    const ly = isVertical ? comp.y - 6 : comp.y - 18;
    ctx.textAlign = isVertical ? 'left' : 'center';

    // Label + value
    let topText = comp.label;
    if (overlays.resistance) {
      if (comp.type === 'resistor') topText += ` · ${formatValue(comp.props.resistance, 'Ω')}`;
      else if (comp.type === 'dc_voltage') topText += ` · ${formatValue(comp.props.voltage, 'V')}`;
      else if (comp.type === 'dc_current') topText += ` · ${formatValue(comp.props.current, 'A')}`;
      else if (comp.type === 'capacitor') topText += ` · ${formatValue(comp.props.capacitance, 'F')}`;
      else if (comp.type === 'inductor') topText += ` · ${formatValue(comp.props.inductance, 'H')}`;
    }
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(topText, lx, ly);

    // Live electrical overlays
    if (meas) {
      ctx.font = '500 10px "JetBrains Mono", monospace';
      let yOff = isVertical ? comp.y + 8 : comp.y + 24;
      const lines = [];
      if (overlays.voltage && meas.V !== undefined) {
        const displayV = comp.type === 'resistor' ? Math.abs(meas.V) : meas.V;
        lines.push({ text: `V=${formatValue(displayV, 'V', 3)}`, color: '#38bdf8' });
      }
      if (overlays.current && meas.I !== undefined) {
        lines.push({ text: `I=${formatValue(meas.I, 'A', 3)}`, color: '#f59e0b' });
      }
      if (overlays.power && meas.P !== undefined) {
        lines.push({ text: `P=${formatValue(meas.P, 'W', 3)}`, color: '#a78bfa' });
      }

      for (const line of lines) {
        ctx.fillStyle = line.color;
        ctx.fillText(line.text, lx, yOff);
        yOff += 12;
      }
    }

    ctx.restore();
  }

  _drawNodeBadges(ctx, netlist, nodeVoltages, selection) {
    ctx.save();
    ctx.font = '600 10px "JetBrains Mono", monospace';
    for (const [nid, ninfo] of netlist.nodes.entries()) {
      if (nid === 0 || ninfo.points.length === 0) continue;
      // Pick top-most point for label
      let best = ninfo.points[0];
      for (const pt of ninfo.points) {
        if (pt.y < best.y || (pt.y === best.y && pt.x < best.x)) best = pt;
      }
      const v = nodeVoltages.get(nid) ?? 0;
      const text = `${ninfo.label}: ${formatValue(v, 'V', 3)}`;
      const isSelected = selection?.kind === 'node' && selection.id === nid;
      const w = ctx.measureText(text).width + 10;

      ctx.fillStyle = isSelected ? 'rgba(59, 130, 246, 0.25)' : 'rgba(14, 20, 31, 0.85)';
      ctx.strokeStyle = isSelected ? '#3b82f6' : '#33435e';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(best.x + 6, best.y - 18, w, 16, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'left';
      ctx.fillText(text, best.x + 11, best.y - 6);
    }
    ctx.restore();
  }
}

