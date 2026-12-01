import { PRESET_CIRCUITS } from '../storage/presets.js';
import {
  listSavedProjects,
  deleteProject,
  duplicateProject,
  renameProject,
  exportCircuitJSON,
  exportCanvasPNG
} from '../storage/projects.js';

export class ModalManager {
  constructor() {
    this.backdrop = document.getElementById('modal-backdrop');
    this.titleEl = document.getElementById('modal-title');
    this.bodyEl = document.getElementById('modal-body');
    this.footerEl = document.getElementById('modal-footer');
    this.closeBtn = document.getElementById('modal-close');

    this.closeBtn.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
  }

  open(title, bodyHtml, footerHtml = '') {
    this.titleEl.textContent = title;
    this.bodyEl.innerHTML = bodyHtml;
    this.footerEl.innerHTML = footerHtml;
    this.backdrop.classList.add('open');
  }

  close() {
    this.backdrop.classList.remove('open');
  }

  openProjectsModal(onLoadCircuitData, onImportJSON) {
    const render = () => {
      const saved = listSavedProjects();
      const body = `
        <div style="margin-bottom:14px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <strong style="font-size:12px;text-transform:uppercase;color:var(--text-secondary)">Saved Circuits (Local)</strong>
            <label class="btn btn-sm" style="cursor:pointer;">
              Import JSON
              <input id="import-json-input" type="file" accept=".json" style="display:none" />
            </label>
          </div>
          ${saved.length === 0 ? '<p style="color:var(--text-muted);font-size:12px;">No saved circuits yet. Click Save in the header to store your current circuit.</p>' : `
            <div style="display:grid;gap:6px;">
              ${saved.map((p) => `
                <div class="diag-item" style="align-items:center;">
                  <div>
                    <div class="diag-title">${escapeHtml(p.name)}</div>
                    <div class="diag-desc">${p.components?.length || 0} components · ${p.wires?.length || 0} wires</div>
                  </div>
                  <div style="display:flex;gap:4px;">
                    <button class="btn btn-sm btn-primary" data-load-saved="${p.id}">Open</button>
                    <button class="btn btn-sm" data-dup-saved="${p.id}">Duplicate</button>
                    <button class="btn btn-sm" data-ren-saved="${p.id}">Rename</button>
                    <button class="btn btn-sm" data-del-saved="${p.id}" style="color:var(--color-error)">Delete</button>
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        <div>
          <strong style="font-size:12px;text-transform:uppercase;color:var(--text-secondary);display:block;margin-bottom:8px;">Reference &amp; Validation Presets</strong>
          <div style="display:grid;gap:6px;">
            ${PRESET_CIRCUITS.map((p) => `
              <div class="diag-item" style="align-items:center;">
                <div>
                  <div class="diag-title">${p.name}</div>
                  <div class="diag-desc">${p.description}</div>
                </div>
                <button class="btn btn-sm" data-load-preset="${p.id}">Load</button>
              </div>
            `).join('')}
          </div>
        </div>
      `;

      this.open('Projects & Presets', body, `<button id="modal-done-btn" class="btn btn-sm">Close</button>`);
      this.footerEl.querySelector('#modal-done-btn').addEventListener('click', () => this.close());

      this.bodyEl.querySelector('#import-json-input')?.addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result));
            onImportJSON(parsed);
            this.close();
          } catch {
            alert('Invalid Circute JSON file.');
          }
        };
        reader.readAsText(file);
      });

      this.bodyEl.querySelectorAll('[data-load-saved]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const found = saved.find((x) => x.id === btn.dataset.loadSaved);
          if (found) {
            onLoadCircuitData(found);
            this.close();
          }
        });
      });

      this.bodyEl.querySelectorAll('[data-dup-saved]').forEach((btn) => {
        btn.addEventListener('click', () => {
          duplicateProject(btn.dataset.dupSaved);
          render();
        });
      });

      this.bodyEl.querySelectorAll('[data-ren-saved]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cur = saved.find((x) => x.id === btn.dataset.renSaved);
          const next = prompt('Enter new circuit name:', cur?.name || '');
          if (next && next.trim()) {
            renameProject(btn.dataset.renSaved, next.trim());
            render();
          }
        });
      });

      this.bodyEl.querySelectorAll('[data-del-saved]').forEach((btn) => {
        btn.addEventListener('click', () => {
          deleteProject(btn.dataset.delSaved);
          render();
        });
      });

      this.bodyEl.querySelectorAll('[data-load-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const found = PRESET_CIRCUITS.find((x) => x.id === btn.dataset.loadPreset);
          if (found) {
            onLoadCircuitData({ ...structuredClone(found), id: `ckt_${Date.now()}` });
            this.close();
          }
        });
      });
    };

    render();
  }

  openExportModal(circuit, canvas) {
    this.open(
      'Export Circuit',
      `
        <div style="display:grid;gap:10px;">
          <div class="diag-item" style="align-items:center;">
            <div>
              <div class="diag-title">Export Project JSON (.circute.json)</div>
              <div class="diag-desc">Save full schematic, component values, and wiring for re-importing later.</div>
            </div>
            <button id="exp-json-btn" class="btn btn-sm btn-primary">Download JSON</button>
          </div>
          <div class="diag-item" style="align-items:center;">
            <div>
              <div class="diag-title">Export Schematic Diagram (.png)</div>
              <div class="diag-desc">Download a high-resolution PNG image of the current workspace.</div>
            </div>
            <button id="exp-png-btn" class="btn btn-sm">Download PNG</button>
          </div>
        </div>
      `,
      `<button id="exp-close" class="btn btn-sm">Close</button>`
    );
    this.bodyEl.querySelector('#exp-json-btn').addEventListener('click', () => exportCircuitJSON(circuit));
    this.bodyEl.querySelector('#exp-png-btn').addEventListener('click', () => exportCanvasPNG(canvas, circuit.name));
    this.footerEl.querySelector('#exp-close').addEventListener('click', () => this.close());
  }

  confirmUnsavedChanges(circuitName, onSaveAndContinue, onDiscardAndContinue) {
    this.open(
      'Unsaved Changes',
      `<p style="font-size:13px;color:var(--text-secondary);">
        <strong>${escapeHtml(circuitName || 'Untitled Circuit')}</strong> has unsaved changes. Would you like to save before starting a new circuit?
      </p>`,
      `
        <button id="unsaved-cancel" class="btn btn-sm">Cancel</button>
        <button id="unsaved-discard" class="btn btn-sm" style="color:var(--color-error)">Discard</button>
        <button id="unsaved-save" class="btn btn-sm btn-primary">Save &amp; New</button>
      `
    );
    this.footerEl.querySelector('#unsaved-cancel').addEventListener('click', () => this.close());
    this.footerEl.querySelector('#unsaved-discard').addEventListener('click', () => {
      this.close();
      onDiscardAndContinue();
    });
    this.footerEl.querySelector('#unsaved-save').addEventListener('click', () => {
      this.close();
      onSaveAndContinue();
    });
  }

  openAboutModal() {
    this.open(
      'About Circute',
      `
        <div style="display:grid;gap:12px;">
          <div>
            <h2 style="font-size:18px;font-weight:700;letter-spacing:-0.02em;">Circute</h2>
            <p style="color:var(--accent-blue);font-size:13px;font-weight:500;">Understand Every Connection.</p>
            <p style="color:var(--text-secondary);font-size:12px;margin-top:4px;">
              Interactive Electrical Circuit Simulator · Engineered by <strong>Aerone Carl Peñol</strong>
            </p>
          </div>
          <div class="equation-box" style="font-size:11px;">Keyboard Shortcuts:
  V         Select / Move tool
  W         Draw Wire tool (or click any terminal pin)
  H         Pan workspace
  R         Rotate selected component / placement 90°
  Del       Delete selected component or wire
  Esc       Cancel placement / wire draft
  Ctrl+Z    Undo
  Ctrl+Y    Redo
  Ctrl+S    Save circuit locally</div>
          <p style="font-size:12px;color:var(--text-secondary);">
            Circute solves electrical networks using Modified Nodal Analysis (MNA) and provides real-time
            per-resistor measurements, KCL/KVL verification, Thevenin &amp; Norton equivalents, and power conservation analysis.
          </p>
        </div>
      `,
      `<button id="about-close" class="btn btn-sm btn-primary">Got it</button>`
    );
    this.footerEl.querySelector('#about-close').addEventListener('click', () => this.close());
  }
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
