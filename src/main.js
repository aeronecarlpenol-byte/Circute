import { Circuit } from './core/circuit.js';
import { solveCircuit } from './solver/mna.js';
import { SchematicRenderer } from './editor/renderer.js';
import { EditorInteraction } from './editor/interaction.js';
import { PRESET_CIRCUITS } from './storage/presets.js';
import { saveProject } from './storage/projects.js';
import { renderLeftSidebar } from './ui/leftSidebar.js';
import { renderRightSidebar } from './ui/rightSidebar.js';
import { renderBottomPanel } from './ui/bottomPanel.js';
import { ModalManager } from './ui/modals.js';

class CircuteApp {
  constructor() {
    this.circuit = new Circuit(structuredClone(PRESET_CIRCUITS[3])); // Start with Mixed Circuit (Test 4)
    this.solution = null;
    this.autoSolve = true;
    this.isPaused = false;
    this.isTransientRunning = false;
    this.simTime = 0;
    this.transientDt = 1e-4; // 0.1 ms
    this.transientState = new Map();

    this.activeTab = 'results';
    this.analysisTopic = 'ohms_law';
    this.theveninNodes = { nodeA: 1, nodeB: 0 };

    this.overlays = {
      voltage: true,
      current: true,
      resistance: true,
      power: false,
      nodes: true,
      flow: true
    };

    this.canvas = document.getElementById('circuit-canvas');
    this.renderer = new SchematicRenderer(this.canvas);
    this.modals = new ModalManager();

    this.interaction = new EditorInteraction(this.canvas, this.renderer, {
      getCircuit: () => this.circuit,
      getNetlist: () => this.solution?.netlist || this.circuit.extractNetlist(),
      onPlaceComponent: (type, x, y, rot) => this.placeComponent(type, x, y, rot),
      onSelectionChange: (sel) => this.handleSelectionChange(sel),
      onCircuitMutated: (recalc) => this.handleCircuitMutated(recalc),
      onStateChange: () => this.syncUI(),
      onZoomChange: (z) => this.updateZoomLabel(z)
    });

    this._bindDOM();
    this.renderer.centerView(this.circuit);
    this.solveNow();
    this.syncUI();
    this._startRenderLoop();
  }

  _bindDOM() {
    const projectNameInput = document.getElementById('project-name-input');
    projectNameInput.value = this.circuit.name;
    projectNameInput.addEventListener('change', () => {
      this.circuit.name = projectNameInput.value.trim() || 'Untitled Circuit';
      projectNameInput.value = this.circuit.name;
    });

    // Header actions
    document.getElementById('btn-new-circuit').addEventListener('click', () => {
      this.circuit = new Circuit({ name: 'Untitled Circuit', components: [], wires: [] });
      this.interaction.selection = null;
      this.resetTransient();
      this.renderer.centerView(this.circuit);
      this.solveNow();
      this.syncUI();
    });

    document.getElementById('btn-projects').addEventListener('click', () => {
      this.modals.openProjectsModal(
        (data) => this.loadCircuitData(data),
        (data) => this.loadCircuitData(data)
      );
    });

    document.getElementById('btn-save-circuit').addEventListener('click', () => {
      saveProject(this.circuit);
      this._flashHint(`Saved "${this.circuit.name}" to local storage.`);
    });

    document.getElementById('btn-export-menu').addEventListener('click', () => {
      this.modals.openExportModal(this.circuit, this.canvas);
    });

    document.getElementById('btn-about').addEventListener('click', () => {
      this.modals.openAboutModal();
    });

    document.getElementById('btn-undo').addEventListener('click', () => this.undo());
    document.getElementById('btn-redo').addEventListener('click', () => this.redo());

    // Workspace tools
    document.querySelectorAll('[data-tool]').forEach((btn) => {
      btn.addEventListener('click', () => this.setTool(btn.dataset.tool));
    });

    document.getElementById('btn-rotate').addEventListener('click', () => this.rotateSelected());
    document.getElementById('btn-delete').addEventListener('click', () => this.deleteSelected());
    document.getElementById('btn-clear').addEventListener('click', () => {
      this.circuit.clear(true);
      this.interaction.selection = null;
      this.resetTransient();
      this.solveNow();
      this.syncUI();
    });

    document.getElementById('btn-zoom-in').addEventListener('click', () => {
      const rect = this.canvas.getBoundingClientRect();
      this.interaction.zoomAt(rect.width / 2, rect.height / 2, 1.2);
    });
    document.getElementById('btn-zoom-out').addEventListener('click', () => {
      const rect = this.canvas.getBoundingClientRect();
      this.interaction.zoomAt(rect.width / 2, rect.height / 2, 0.83);
    });
    document.getElementById('btn-zoom-fit').addEventListener('click', () => {
      this.renderer.centerView(this.circuit);
      this.updateZoomLabel(this.renderer.viewport.zoom);
    });

    // Simulation controls
    document.getElementById('btn-sim-run').addEventListener('click', () => {
      this.isPaused = false;
      if (this._hasReactiveOrTimeSources()) {
        this.isTransientRunning = true;
      } else {
        this.isTransientRunning = false;
        this.solveNow();
      }
      this.syncUI();
    });

    document.getElementById('btn-sim-pause').addEventListener('click', () => {
      this.isPaused = !this.isPaused;
      this.isTransientRunning = false;
      this.syncUI();
    });

    document.getElementById('btn-sim-step').addEventListener('click', () => {
      this.isPaused = false;
      if (this._hasReactiveOrTimeSources()) {
        this.stepTransient();
      } else {
        this.solveNow();
      }
      this.syncUI();
    });

    document.getElementById('btn-sim-reset').addEventListener('click', () => {
      this.resetTransient();
      this.solveNow();
      this.syncUI();
    });

    const autoChk = document.getElementById('chk-auto-solve');
    autoChk.addEventListener('change', () => {
      this.autoSolve = autoChk.checked;
      if (this.autoSolve) this.solveNow();
      this.syncUI();
    });

    // Overlay checkboxes
    const bindOverlay = (id, key) => {
      const el = document.getElementById(id);
      el.addEventListener('change', () => {
        this.overlays[key] = el.checked;
      });
    };
    bindOverlay('ov-voltage', 'voltage');
    bindOverlay('ov-current', 'current');
    bindOverlay('ov-resistance', 'resistance');
    bindOverlay('ov-power', 'power');
    bindOverlay('ov-nodes', 'nodes');
    bindOverlay('ov-flow', 'flow');

    // Bottom tabs
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('bottom-panel').classList.remove('collapsed');
        this.syncBottomPanel();
      });
    });

    document.getElementById('btn-toggle-bottom').addEventListener('click', () => {
      document.getElementById('bottom-panel').classList.toggle('collapsed');
    });

    // Mobile nav
    const leftSb = document.getElementById('sidebar-left');
    const rightSb = document.getElementById('sidebar-right');
    document.getElementById('mob-btn-library').addEventListener('click', () => {
      leftSb.classList.toggle('mobile-open');
      rightSb.classList.remove('mobile-open');
    });
    document.getElementById('mob-btn-inspector').addEventListener('click', () => {
      rightSb.classList.toggle('mobile-open');
      leftSb.classList.remove('mobile-open');
    });
    document.getElementById('mob-btn-canvas').addEventListener('click', () => {
      leftSb.classList.remove('mobile-open');
      rightSb.classList.remove('mobile-open');
    });

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveProject(this.circuit);
        this._flashHint(`Saved "${this.circuit.name}" locally.`);
      } else if (e.key.toLowerCase() === 'v') {
        this.setTool('select');
      } else if (e.key.toLowerCase() === 'w') {
        this.setTool('wire');
      } else if (e.key.toLowerCase() === 'h') {
        this.setTool('pan');
      } else if (e.key.toLowerCase() === 'r') {
        if (this.interaction.placingType) {
          this.interaction.placingRotation = (this.interaction.placingRotation + 90) % 360;
        } else {
          this.rotateSelected();
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        this.deleteSelected();
      } else if (e.key === 'Escape') {
        this.interaction.placingType = null;
        this.interaction.wireStart = null;
        this.interaction.wireDraft = null;
        this.syncUI();
      }
    });
  }

  _hasReactiveOrTimeSources() {
    return this.circuit.components.some((c) =>
      ['capacitor', 'inductor', 'ac_voltage', 'pulse_voltage'].includes(c.type)
    );
  }

  setTool(tool) {
    this.interaction.tool = tool;
    this.interaction.placingType = null;
    this.interaction.wireStart = null;
    this.interaction.wireDraft = null;
    document.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === tool));
    this.syncUI();
  }

  placeComponent(type, x, y, rot) {
    const comp = this.circuit.addComponent(type, x, y, rot, null, null, true);
    this.interaction.selection = { kind: 'component', id: comp.id };
    if (this.autoSolve) this.solveNow();
    this.syncUI();
  }

  rotateSelected() {
    const sel = this.interaction.selection;
    if (!sel || sel.kind !== 'component') return;
    const comp = this.circuit.components.find((c) => c.id === sel.id);
    if (!comp) return;
    this.circuit.snapshot();
    comp.rotation = ((comp.rotation || 0) + 90) % 360;
    if (this.autoSolve) this.solveNow();
    this.syncUI();
  }

  deleteSelected() {
    const sel = this.interaction.selection;
    if (!sel) return;
    if (sel.kind === 'component') {
      this.circuit.removeComponent(sel.id, true);
    } else if (sel.kind === 'wire') {
      this.circuit.removeWire(sel.id, true);
    }
    this.interaction.selection = null;
    if (this.autoSolve) this.solveNow();
    this.syncUI();
  }

  undo() {
    if (this.circuit.undo()) {
      this.interaction.selection = null;
      if (this.autoSolve) this.solveNow();
      this.syncUI();
    }
  }

  redo() {
    if (this.circuit.redo()) {
      this.interaction.selection = null;
      if (this.autoSolve) this.solveNow();
      this.syncUI();
    }
  }

  loadCircuitData(data) {
    this.circuit = new Circuit(data);
    this.interaction.selection = null;
    this.resetTransient();
    this.renderer.centerView(this.circuit);
    this.updateZoomLabel(this.renderer.viewport.zoom);
    this.solveNow();
    this.syncUI();
  }

  handleSelectionChange(sel) {
    this.syncUI();
  }

  handleCircuitMutated(shouldRecalc) {
    if (shouldRecalc && this.autoSolve) {
      this.solveNow();
    }
    this.syncUI();
  }

  solveNow() {
    this.solution = solveCircuit(this.circuit, {
      isTransient: false,
      time: 0
    });
  }

  resetTransient() {
    this.isTransientRunning = false;
    this.simTime = 0;
    this.transientState.clear();
  }

  stepTransient() {
    this.simTime += this.transientDt;
    const sol = solveCircuit(this.circuit, {
      isTransient: true,
      time: this.simTime,
      dt: this.transientDt,
      prevState: this.transientState
    });
    this.solution = sol;
    if (sol.valid) {
      for (const c of this.circuit.components) {
        const m = sol.measurements.get(c.id);
        if (!m) continue;
        if (c.type === 'capacitor') {
          this.transientState.set(c.id, { v: m.V });
        } else if (c.type === 'inductor') {
          this.transientState.set(c.id, { i: m.I });
        }
      }
    }
  }

  updateZoomLabel(zoom) {
    document.getElementById('zoom-label').textContent = `${Math.round(zoom * 100)}%`;
  }

  _flashHint(msg) {
    const el = document.getElementById('workspace-hint');
    el.innerHTML = msg;
  }

  syncUI() {
    document.getElementById('project-name-input').value = this.circuit.name;
    document.getElementById('btn-undo').disabled = !this.circuit.canUndo();
    document.getElementById('btn-redo').disabled = !this.circuit.canRedo();

    const sel = this.interaction.selection;
    document.getElementById('btn-rotate').disabled = !(sel && sel.kind === 'component');
    document.getElementById('btn-delete').disabled = !(sel && (sel.kind === 'component' || sel.kind === 'wire'));

    // Status badge
    const badge = document.getElementById('sim-status-badge');
    const statusText = document.getElementById('sim-status-text');
    const diags = this.solution?.diagnostics || [];
    const errCount = diags.filter((d) => d.severity === 'error').length;
    const warnCount = diags.filter((d) => d.severity === 'warning').length;

    badge.className = 'status-badge';
    if (this.solution?.valid) {
      badge.classList.add(warnCount > 0 ? 'warning' : 'solved');
      statusText.textContent = this.isPaused ? 'Paused' : warnCount > 0 ? `Solved (${warnCount} warn)` : 'Solved';
    } else {
      badge.classList.add('error');
      statusText.textContent = errCount > 0 ? `${errCount} Error(s)` : 'Not Solved';
    }

    const diagBadge = document.getElementById('diag-count-badge');
    diagBadge.textContent = String(diags.length);
    diagBadge.className = `tab-badge ${errCount > 0 ? 'error' : diags.length === 0 ? 'success' : ''}`;

    const timeReadout = document.getElementById('sim-time-readout');
    timeReadout.textContent = this.simTime > 0 ? `t = ${(this.simTime * 1000).toFixed(2)} ms` : 'DC Steady-State';

    // Left sidebar
    renderLeftSidebar(
      document.getElementById('component-library'),
      document.getElementById('component-search'),
      this.interaction.placingType,
      (type) => {
        this.interaction.placingType = type;
        if (type) {
          this._flashHint(`Click on workspace to place <strong>${type}</strong>. Press <strong>R</strong> to rotate, <strong>Esc</strong> to cancel.`);
        } else {
          this._flashHint('Click a component in the library to place, or press <strong>W</strong> to draw wires.');
        }
        this.syncUI();
      }
    );

    // Right sidebar
    renderRightSidebar(
      document.getElementById('inspector-content'),
      document.getElementById('inspector-header-title'),
      {
        circuit: this.circuit,
        solution: this.solution,
        selection: this.interaction.selection
      },
      {
        onSelect: (newSel) => {
          this.interaction.selection = newSel;
          this.syncUI();
        },
        onUpdateComponent: (id, patch) => {
          const comp = this.circuit.components.find((c) => c.id === id);
          if (!comp) return;
          this.circuit.snapshot();
          if (patch.label !== undefined) comp.label = patch.label;
          if (patch.props) Object.assign(comp.props, patch.props);
          if (this.autoSolve) this.solveNow();
          this.syncUI();
        },
        onRotateSelected: () => this.rotateSelected(),
        onDeleteSelected: () => this.deleteSelected()
      }
    );

    this.syncBottomPanel();
  }

  syncBottomPanel() {
    renderBottomPanel(
      document.getElementById('bottom-content'),
      this.activeTab,
      {
        circuit: this.circuit,
        solution: this.solution,
        selection: this.interaction.selection,
        analysisTopic: this.analysisTopic,
        theveninNodes: this.theveninNodes
      },
      {
        onSelect: (sel) => {
          this.interaction.selection = sel;
          this.syncUI();
        },
        onChangeAnalysisTopic: (topic) => {
          this.analysisTopic = topic;
          this.syncBottomPanel();
        },
        onChangeTheveninNodes: (a, b) => {
          this.theveninNodes = { nodeA: a, nodeB: b };
          this.syncBottomPanel();
        }
      }
    );
  }

  _startRenderLoop() {
    let lastTs = performance.now();
    const tick = (now) => {
      const dtAnim = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      if (this.isTransientRunning && !this.isPaused) {
        this.stepTransient();
        document.getElementById('sim-time-readout').textContent = `t = ${(this.simTime * 1000).toFixed(2)} ms`;
      }

      this.renderer.render({
        circuit: this.circuit,
        solution: this.solution,
        selection: this.interaction.selection,
        hover: this.interaction.hover,
        wireDraft: this.interaction.wireDraft,
        placingType: this.interaction.placingType,
        placingRotation: this.interaction.placingRotation,
        cursorWorld: this.interaction.cursorWorld,
        overlays: this.overlays,
        dtAnim: this.isPaused ? 0 : dtAnim
      });

      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__circute = new CircuteApp();
});
