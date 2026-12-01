import { Circuit } from './core/circuit.js';
import { solveCircuit } from './solver/mna.js';
import { SchematicRenderer } from './editor/renderer.js';
import { EditorInteraction } from './editor/interaction.js';
import { PRESET_CIRCUITS } from './storage/presets.js';
import { saveProject } from './storage/projects.js';
import { renderLeftSidebar } from './ui/leftSidebar.js';
import { renderRightSidebar } from './ui/rightSidebar.js';
import { ModalManager } from './ui/modals.js';

class CircuteApp {
  constructor() {
    this.circuit = new Circuit({ name: 'Untitled Circuit', components: [], wires: [] });
    this.solution = null;
    this.isDirty = false;
    this.autoSolve = true;
    this.isPaused = false;
    this.isTransientRunning = false;
    this.simSpeed = 1.0;
    this.simTime = 0;
    this.transientDt = 1e-4; // 0.1 ms
    this.transientState = new Map();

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
      this.isDirty = true;
    });

    // Header actions
    const createEmptyCircuit = () => {
      this.circuit = new Circuit({ name: 'Untitled Circuit', components: [], wires: [] });
      this.interaction.selection = null;
      this.interaction.wireStart = null;
      this.interaction.wireDraft = null;
      this.interaction.placingType = null;
      this.isDirty = false;
      this.resetTransient();
      this.renderer.centerView(this.circuit);
      this._flashHint('Click a component in the library to place, or press <strong>W</strong> to draw wires.');
      this.solveNow();
      this.syncUI();
    };

    document.getElementById('btn-new-circuit').addEventListener('click', () => {
      if (this.isDirty && (this.circuit.components.length > 0 || this.circuit.wires.length > 0)) {
        this.modals.confirmUnsavedChanges(
          this.circuit.name,
          () => {
            saveProject(this.circuit);
            createEmptyCircuit();
          },
          () => createEmptyCircuit()
        );
      } else {
        createEmptyCircuit();
      }
    });

    document.getElementById('btn-empty-open-lib')?.addEventListener('click', () => {
      if (window.innerWidth <= 960) {
        document.getElementById('mob-btn-library').click();
      } else {
        document.getElementById('component-search').focus();
      }
    });

    document.getElementById('btn-projects').addEventListener('click', () => {
      this.modals.openProjectsModal(
        (data) => this.loadCircuitData(data),
        (data) => this.loadCircuitData(data)
      );
    });

    document.getElementById('btn-save-circuit').addEventListener('click', () => {
      saveProject(this.circuit);
      this.isDirty = false;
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
    document.getElementById('btn-duplicate').addEventListener('click', () => this.duplicateSelected());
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

    document.getElementById('btn-sim-reset').addEventListener('click', () => {
      this.resetTransient();
      this.solveNow();
      this.syncUI();
    });

    const speedSlider = document.getElementById('sim-speed-slider');
    const speedLabel = document.getElementById('sim-speed-label');
    speedSlider.addEventListener('input', () => {
      this.simSpeed = parseFloat(speedSlider.value) || 1.0;
      speedLabel.textContent = `${this.simSpeed.toFixed(2).replace(/\.00$/, '.0')}x`;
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

    // Mobile / Tablet drawers
    const leftSb = document.getElementById('sidebar-left');
    const rightSb = document.getElementById('sidebar-right');
    const mobLib = document.getElementById('mob-btn-library');
    const mobCan = document.getElementById('mob-btn-canvas');
    const mobInsp = document.getElementById('mob-btn-inspector');
    const syncMobNav = () => {
      const libOpen = leftSb.classList.contains('mobile-open');
      const inspOpen = rightSb.classList.contains('mobile-open');
      const canActive = !libOpen && !inspOpen;
      mobLib.classList.toggle('active', libOpen);
      mobLib.setAttribute('aria-pressed', String(libOpen));
      mobInsp.classList.toggle('active', inspOpen);
      mobInsp.setAttribute('aria-pressed', String(inspOpen));
      mobCan.classList.toggle('active', canActive);
      mobCan.setAttribute('aria-pressed', String(canActive));
    };

    mobLib.addEventListener('click', () => {
      leftSb.classList.toggle('mobile-open');
      rightSb.classList.remove('mobile-open');
      syncMobNav();
    });
    mobInsp.addEventListener('click', () => {
      rightSb.classList.toggle('mobile-open');
      leftSb.classList.remove('mobile-open');
      syncMobNav();
    });
    mobCan.addEventListener('click', () => {
      leftSb.classList.remove('mobile-open');
      rightSb.classList.remove('mobile-open');
      syncMobNav();
    });
    document.getElementById('btn-close-left')?.addEventListener('click', () => {
      leftSb.classList.remove('mobile-open');
      syncMobNav();
    });
    document.getElementById('btn-close-right')?.addEventListener('click', () => {
      rightSb.classList.remove('mobile-open');
      syncMobNav();
    });
    this._closeMobileDrawers = () => {
      leftSb.classList.remove('mobile-open');
      rightSb.classList.remove('mobile-open');
      syncMobNav();
    };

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
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        this.duplicateSelected();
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
      } else if (e.key === 'Enter' && document.activeElement === this.canvas) {
        const sel = this.interaction.selection;
        if (sel?.kind === 'component') {
          const comp = this.circuit.components.find((c) => c.id === sel.id);
          if (comp?.type === 'spst_switch') {
            this.circuit.snapshot();
            comp.props.closed = !comp.props.closed;
            if (this.autoSolve) this.solveNow();
            this.syncUI();
          } else if (comp?.type === 'spdt_switch') {
            this.circuit.snapshot();
            comp.props.position = (comp.props.position || 'A') === 'A' ? 'B' : 'A';
            if (this.autoSolve) this.solveNow();
            this.syncUI();
          }
        }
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
    document.querySelectorAll('[data-tool]').forEach((b) => {
      const isAct = b.dataset.tool === tool;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-pressed', String(isAct));
    });
    this.syncUI();
  }

  placeComponent(type, x, y, rot) {
    const res = this.circuit.placeComponentSmart(type, x, y, rot, null, null, true);
    if (!res.ok) {
      this._flashHint(`<span style="color:var(--color-warning)">Cannot place here: ${res.reason}</span>`);
      return;
    }
    this.interaction.selection = { kind: 'component', id: res.component.id };
    this.isDirty = true;
    if (res.insertedOnWire) {
      this._flashHint(`Inserted <strong>${res.component.label}</strong> into wire.`);
    }
    if (this.autoSolve) this.solveNow();
    this.syncUI();
  }

  rotateSelected() {
    const sel = this.interaction.selection;
    if (!sel || sel.kind !== 'component') return;
    if (this.circuit.rotateComponent(sel.id, true)) {
      this.isDirty = true;
      if (this.autoSolve) this.solveNow();
      this.syncUI();
    }
  }

  duplicateSelected() {
    const sel = this.interaction.selection;
    if (!sel || sel.kind !== 'component') return;
    const copy = this.circuit.duplicateComponent(sel.id, true);
    if (copy) {
      this.interaction.selection = { kind: 'component', id: copy.id };
      this.isDirty = true;
      if (this.autoSolve) this.solveNow();
      this.syncUI();
    }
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
    this.isDirty = true;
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
    this.isDirty = false;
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
    this.isDirty = true;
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
    document.getElementById('btn-duplicate').disabled = !(sel && sel.kind === 'component');
    document.getElementById('btn-delete').disabled = !(sel && (sel.kind === 'component' || sel.kind === 'wire'));

    const isEmpty = this.circuit.components.length === 0 && this.circuit.wires.length === 0;
    const emptyOverlay = document.getElementById('empty-state-overlay');
    if (emptyOverlay) emptyOverlay.hidden = !isEmpty;

    document.getElementById('btn-sim-run').disabled = isEmpty;
    document.getElementById('btn-sim-pause').disabled = isEmpty;
    document.getElementById('btn-sim-reset').disabled = isEmpty && this.simTime === 0;

    // Status badge
    const badge = document.getElementById('sim-status-badge');
    const statusText = document.getElementById('sim-status-text');
    const diags = this.solution?.diagnostics || [];
    const errCount = diags.filter((d) => d.severity === 'error').length;
    const warnCount = diags.filter((d) => d.severity === 'warning').length;

    badge.className = 'status-badge';
    if (isEmpty) {
      statusText.textContent = 'Empty';
    } else if (this.solution?.valid) {
      badge.classList.add(warnCount > 0 ? 'warning' : 'solved');
      statusText.textContent = this.isPaused ? 'Paused' : warnCount > 0 ? `Solved (${warnCount} warn)` : 'Solved';
    } else {
      badge.classList.add('error');
      statusText.textContent = errCount > 0 ? `${errCount} Error(s)` : 'Not Solved';
    }

    const inlineDiag = document.getElementById('sim-inline-diag');
    const firstIssue = diags.find((d) => d.severity === 'error') || diags.find((d) => d.severity === 'warning');
    if (isEmpty) {
      inlineDiag.textContent = 'Workspace ready.';
      inlineDiag.style.color = 'var(--text-secondary)';
    } else if (firstIssue) {
      inlineDiag.textContent = `${firstIssue.title}${firstIssue.fix ? ' — ' + firstIssue.fix : ''}`;
      inlineDiag.style.color = firstIssue.severity === 'error' ? 'var(--color-error)' : 'var(--color-warning)';
    } else {
      inlineDiag.textContent = 'Circuit connected and solved.';
      inlineDiag.style.color = 'var(--text-secondary)';
    }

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
          this._closeMobileDrawers?.();
          this._flashHint(`Tap or click on workspace to place <strong>${type}</strong>. Press <strong>R</strong> to rotate, <strong>Esc</strong> to cancel.`);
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
        onDuplicateSelected: () => this.duplicateSelected(),
        onDeleteSelected: () => this.deleteSelected()
      }
    );
  }

  _startRenderLoop() {
    const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let lastTs = performance.now();
    const tick = (now) => {
      const dtAnim = Math.min(0.05, (now - lastTs) / 1000) * this.simSpeed;
      lastTs = now;

      if (this.isTransientRunning && !this.isPaused) {
        this.stepTransient();
        document.getElementById('sim-time-readout').textContent = `t = ${(this.simTime * 1000).toFixed(2)} ms`;
      }

      const allowFlow = this.overlays.flow && !this.isPaused && !reducedMotionQuery.matches;
      this.renderer.render({
        circuit: this.circuit,
        solution: this.solution,
        selection: this.interaction.selection,
        hover: this.interaction.hover,
        wireDraft: this.interaction.wireDraft,
        placingType: this.interaction.placingType,
        placingRotation: this.interaction.placingRotation,
        cursorWorld: this.interaction.cursorWorld,
        overlays: { ...this.overlays, flow: allowFlow },
        dtAnim: allowFlow ? dtAnim : 0
      });

      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__circute = new CircuteApp();
});
