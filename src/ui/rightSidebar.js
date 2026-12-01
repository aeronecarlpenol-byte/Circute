import { COMPONENT_DEFS } from '../core/components.js';
import { formatValue, parseSIValue } from '../core/units.js';

export function renderRightSidebar(container, titleEl, state, callbacks) {
  const { circuit, solution, selection } = state;
  const netlist = solution?.netlist || circuit.extractNetlist();

  if (!selection) {
    titleEl.textContent = 'Circuit Overview';
    renderOverview(container, circuit, solution, netlist, callbacks);
    return;
  }

  if (selection.kind === 'component') {
    const comp = circuit.components.find((c) => c.id === selection.id);
    if (!comp) {
      titleEl.textContent = 'Inspector';
      container.innerHTML = '<p style="color:var(--text-muted)">Component not found.</p>';
      return;
    }
    titleEl.textContent = `${comp.label} (${COMPONENT_DEFS[comp.type]?.name || comp.type})`;
    renderComponentInspector(container, comp, solution, netlist, callbacks);
    return;
  }

  if (selection.kind === 'wire') {
    const wire = circuit.wires.find((w) => w.id === selection.id);
    if (!wire) {
      titleEl.textContent = 'Inspector';
      container.innerHTML = '<p style="color:var(--text-muted)">Wire not found.</p>';
      return;
    }
    titleEl.textContent = 'Wire Inspector';
    renderWireInspector(container, wire, solution, netlist, callbacks);
    return;
  }

  if (selection.kind === 'node') {
    titleEl.textContent = `Node Inspector`;
    renderNodeInspector(container, selection.id, circuit, solution, netlist, callbacks);
  }
}

function renderOverview(container, circuit, solution, netlist, callbacks) {
  if (circuit.components.length === 0 && circuit.wires.length === 0) {
    container.innerHTML = `
      <div class="inspector-section">
        <div class="inspector-title">Empty Workspace</div>
        <p style="font-size:12px;color:var(--text-secondary);">
          Add components from the library on the left, then wire their terminals together.
        </p>
      </div>
    `;
    return;
  }

  const resistors = circuit.components.filter((c) => c.type === 'resistor');
  const nodes = Array.from(netlist.nodes.values());

  let html = `
    <div class="inspector-section">
      <div class="inspector-title">Network Summary</div>
      <table class="measurement-table">
        <tr><th>Components</th><td class="val">${circuit.components.length}</td></tr>
        <tr><th>Wires</th><td class="val">${circuit.wires.length}</td></tr>
        <tr><th>Electrical Nodes</th><td class="val">${nodes.length}</td></tr>
        <tr><th>Ground Reference</th><td class="val">${netlist.hasGround ? 'Connected (0 V)' : '<span style="color:var(--color-error)">Missing</span>'}</td></tr>
      </table>
    </div>
  `;

  if (resistors.length > 0) {
    html += `<div class="inspector-section"><div class="inspector-title">Resistors (Click to Inspect)</div>`;
    for (const r of resistors) {
      const m = solution?.valid ? solution.measurements.get(r.id) : null;
      html += `
        <button class="btn" data-select-comp="${r.id}" style="width:100%;justify-content:space-between;margin-bottom:4px;height:auto;padding:6px 8px;">
          <span style="font-weight:600">${r.label} <span style="color:var(--text-muted)">(${formatValue(r.props.resistance, 'Ω')})</span></span>
          <span style="font-family:var(--font-mono);font-size:11px;color:var(--color-voltage)">
            ${m ? `${formatValue(Math.abs(m.V), 'V', 3)} · ${formatValue(m.I, 'A', 3)}` : '—'}
          </span>
        </button>
      `;
    }
    html += `</div>`;
  }

  if (nodes.length > 0) {
    html += `<div class="inspector-section"><div class="inspector-title">Node Voltages</div>`;
    for (const n of nodes) {
      const v = solution?.valid ? solution.nodeVoltages.get(n.id) : null;
      html += `
        <button class="btn" data-select-node="${n.id}" style="width:100%;justify-content:space-between;margin-bottom:4px;">
          <span>${n.label}</span>
          <span style="font-family:var(--font-mono);color:var(--color-voltage)">${v !== null && v !== undefined ? formatValue(v, 'V', 4) : '—'}</span>
        </button>
      `;
    }
    html += `</div>`;
  }

  const diags = (solution?.diagnostics || []).filter((d) => d.severity === 'error' || d.severity === 'warning');
  if (diags.length > 0) {
    html += `<div class="inspector-section"><div class="inspector-title">Circuit Checks</div><div class="diag-list">`;
    for (const d of diags) {
      html += `
        <div class="diag-item ${d.severity}">
          <div>
            <div class="diag-title">${d.title}</div>
            <div class="diag-desc">${d.fix || d.message}</div>
          </div>
        </div>
      `;
    }
    html += `</div></div>`;
  }

  container.innerHTML = html;
  container.querySelectorAll('[data-select-comp]').forEach((btn) => {
    btn.addEventListener('click', () => callbacks.onSelect({ kind: 'component', id: btn.dataset.selectComp }));
  });
  container.querySelectorAll('[data-select-node]').forEach((btn) => {
    btn.addEventListener('click', () => callbacks.onSelect({ kind: 'node', id: Number(btn.dataset.selectNode) }));
  });
}

function renderComponentInspector(container, comp, solution, netlist, callbacks) {
  const def = COMPONENT_DEFS[comp.type];
  const meas = solution?.valid ? solution.measurements.get(comp.id) : null;
  const cNodes = netlist.componentNodes.get(comp.id) || {};

  let html = '';

  // Dedicated Resistor Measurement Table (Section 7)
  if (comp.type === 'resistor') {
    html += `
      <div class="inspector-section">
        <div class="inspector-title">
          <span>Resistor Measurements</span>
          <span style="font-size:10px;color:var(--accent-blue)">V = |V1 - V2|</span>
        </div>
        ${meas ? `
          <table class="measurement-table">
            <thead>
              <tr><th>Measurement</th><th>Sym</th><th style="text-align:right">Value</th></tr>
            </thead>
            <tbody>
              <tr><td>Resistance</td><td>R</td><td class="val">${formatValue(meas.R, 'Ω', 5)}</td></tr>
              <tr><td>Voltage</td><td>V</td><td class="val val-v">${formatValue(Math.abs(meas.V), 'V', 5)}</td></tr>
              <tr><td>Current</td><td>I</td><td class="val val-i">${formatValue(meas.I, 'A', 5)}</td></tr>
              <tr><td>Power</td><td>P</td><td class="val val-p">${formatValue(meas.P, 'W', 5)}</td></tr>
              <tr><td>Terminal 1</td><td>V1</td><td class="val val-v">${formatValue(meas.V1, 'V', 5)}</td></tr>
              <tr><td>Terminal 2</td><td>V2</td><td class="val val-v">${formatValue(meas.V2, 'V', 5)}</td></tr>
            </tbody>
          </table>
          <div style="margin-top:8px;font-size:11px;color:var(--text-secondary);display:grid;gap:3px;">
            <div>Current Direction: <strong style="color:var(--color-current)">${meas.direction}</strong></div>
            <div>Voltage Polarity: <strong style="color:var(--color-voltage)">${meas.polarity}</strong></div>
            <div>Power State: <strong style="color:var(--color-power)">Absorbed (${formatValue(Math.abs(meas.P), 'W', 4)})</strong></div>
          </div>
        ` : `<p style="color:var(--text-muted);font-size:12px;">Solve circuit to view resistor measurements.</p>`}
      </div>
    `;
  } else if (meas) {
    html += `
      <div class="inspector-section">
        <div class="inspector-title">Electrical Measurements</div>
        <table class="measurement-table">
          ${meas.V1 !== undefined ? `<tr><td>Terminal +/1</td><td>V1</td><td class="val val-v">${formatValue(meas.V1, 'V', 5)}</td></tr>` : ''}
          ${meas.V2 !== undefined ? `<tr><td>Terminal -/2</td><td>V2</td><td class="val val-v">${formatValue(meas.V2, 'V', 5)}</td></tr>` : ''}
          ${meas.V !== undefined ? `<tr><td>Voltage</td><td>V</td><td class="val val-v">${formatValue(meas.V, 'V', 5)}</td></tr>` : ''}
          ${meas.I !== undefined ? `<tr><td>Current</td><td>I</td><td class="val val-i">${formatValue(meas.I, 'A', 5)}</td></tr>` : ''}
          ${meas.P !== undefined ? `<tr><td>Power (${meas.absorbed ? 'Absorbed' : 'Supplied'})</td><td>P</td><td class="val val-p">${formatValue(meas.P, 'W', 5)}</td></tr>` : ''}
        </table>
      </div>
    `;
  }

  // Component Settings / Editable Properties
  html += `
    <div class="inspector-section">
      <div class="inspector-title">Component Settings</div>
      <div class="form-row">
        <label>Label</label>
        <input id="prop-label" class="input-field" type="text" value="${escapeHtml(comp.label)}" />
      </div>
  `;

  for (const field of def.propSchema) {
    const val = comp.props[field.key];
    if (field.type === 'boolean') {
      html += `
        <div class="toggle-row">
          <span>${field.label}</span>
          <button id="prop-${field.key}" class="btn btn-sm ${val ? 'btn-primary' : ''}">${val ? 'Closed (ON)' : 'Open (OFF)'}</button>
        </div>
      `;
    } else if (field.type === 'select') {
      html += `
        <div class="form-row">
          <label>${field.label}</label>
          <select id="prop-${field.key}" class="select-field">
            ${field.options.map((o) => `<option value="${o}" ${o === val ? 'selected' : ''}>${o}</option>`).join('')}
          </select>
        </div>
      `;
    } else {
      const displayVal = field.type === 'si' ? formatValue(val, field.unit, 5) : val;
      html += `
        <div class="form-row">
          <label>${field.label} ${field.unit ? `(${field.unit})` : ''}</label>
          <input id="prop-${field.key}" class="input-field" type="${field.type === 'number' ? 'number' : 'text'}"
            ${field.min !== undefined ? `min="${field.min}"` : ''}
            ${field.max !== undefined ? `max="${field.max}"` : ''}
            ${field.step !== undefined ? `step="${field.step}"` : ''}
            value="${displayVal}" />
        </div>
      `;
    }
  }

  html += `
      <div style="display:flex;gap:6px;margin-top:10px;">
        <button id="insp-rotate" class="btn btn-sm" style="flex:1">Rotate 90°</button>
        <button id="insp-duplicate" class="btn btn-sm" style="flex:1">Duplicate</button>
        <button id="insp-delete" class="btn btn-sm" style="flex:1;color:var(--color-error)">Delete</button>
      </div>
    </div>
  `;

  // Connected Nodes
  html += `<div class="inspector-section"><div class="inspector-title">Terminal Nodes</div>`;
  for (const [pinId, nid] of Object.entries(cNodes)) {
    const ninfo = netlist.nodes.get(nid);
    const nv = solution?.valid ? solution.nodeVoltages.get(nid) : null;
    html += `
      <button class="btn btn-sm" data-select-node="${nid}" style="width:100%;justify-content:space-between;margin-bottom:4px;">
        <span>Pin ${pinId} → ${ninfo?.label || 'N' + nid}</span>
        <span style="font-family:var(--font-mono);color:var(--color-voltage)">${nv !== null && nv !== undefined ? formatValue(nv, 'V', 4) : '—'}</span>
      </button>
    `;
  }
  html += `</div>`;

  container.innerHTML = html;

  // Bind label edit
  const labelInput = container.querySelector('#prop-label');
  labelInput?.addEventListener('change', () => {
    callbacks.onUpdateComponent(comp.id, { label: labelInput.value.trim() || comp.label });
  });

  // Bind property edits
  for (const field of def.propSchema) {
    const el = container.querySelector(`#prop-${field.key}`);
    if (!el) continue;
    if (field.type === 'boolean') {
      el.addEventListener('click', () => {
        callbacks.onUpdateComponent(comp.id, { props: { [field.key]: !comp.props[field.key] } });
      });
    } else if (field.type === 'select') {
      el.addEventListener('change', () => {
        callbacks.onUpdateComponent(comp.id, { props: { [field.key]: el.value } });
      });
    } else if (field.type === 'number') {
      el.addEventListener('change', () => {
        const num = parseFloat(el.value);
        if (!Number.isNaN(num)) {
          callbacks.onUpdateComponent(comp.id, { props: { [field.key]: num } });
        }
      });
    } else {
      el.addEventListener('change', () => {
        const parsed = parseSIValue(el.value);
        if (!Number.isNaN(parsed)) {
          callbacks.onUpdateComponent(comp.id, { props: { [field.key]: parsed } });
        } else {
          el.value = formatValue(comp.props[field.key], field.unit, 5);
        }
      });
    }
  }

  container.querySelector('#insp-rotate')?.addEventListener('click', () => callbacks.onRotateSelected());
  container.querySelector('#insp-duplicate')?.addEventListener('click', () => callbacks.onDuplicateSelected());
  container.querySelector('#insp-delete')?.addEventListener('click', () => callbacks.onDeleteSelected());
  container.querySelectorAll('[data-select-node]').forEach((btn) => {
    btn.addEventListener('click', () => callbacks.onSelect({ kind: 'node', id: Number(btn.dataset.selectNode) }));
  });
}

function renderWireInspector(container, wire, solution, netlist, callbacks) {
  const nid = netlist.wireNodes.get(wire.id);
  const ninfo = netlist.nodes.get(nid);
  const nv = solution?.valid ? solution.nodeVoltages.get(nid) : null;
  const wc = solution?.valid ? solution.wireCurrents.get(wire.id) : null;

  container.innerHTML = `
    <div class="inspector-section">
      <div class="inspector-title">Wire Properties</div>
      <table class="measurement-table">
        <tr><td>Node</td><td class="val">${ninfo?.label || '—'}</td></tr>
        <tr><td>Node Voltage</td><td class="val val-v">${nv !== null && nv !== undefined ? formatValue(nv, 'V', 5) : '—'}</td></tr>
        <tr><td>Branch Current</td><td class="val val-i">${wc ? formatValue(Math.abs(wc.current), 'A', 5) : '—'}</td></tr>
        <tr><td>Endpoints</td><td class="val">(${wire.x1},${wire.y1}) → (${wire.x2},${wire.y2})</td></tr>
      </table>
      <div style="display:flex;gap:6px;margin-top:10px;">
        <button id="wire-inspect-node" class="btn btn-sm" style="flex:1">Inspect Node ${ninfo?.label || ''}</button>
        <button id="wire-delete" class="btn btn-sm" style="flex:1;color:var(--color-error)">Delete Wire</button>
      </div>
    </div>
  `;

  container.querySelector('#wire-inspect-node')?.addEventListener('click', () => {
    if (nid !== undefined) callbacks.onSelect({ kind: 'node', id: nid });
  });
  container.querySelector('#wire-delete')?.addEventListener('click', () => callbacks.onDeleteSelected());
}

function renderNodeInspector(container, nodeId, circuit, solution, netlist) {
  const ninfo = netlist.nodes.get(nodeId);
  if (!ninfo) {
    container.innerHTML = '<p style="color:var(--text-muted)">Node not found.</p>';
    return;
  }

  const nv = solution?.valid ? solution.nodeVoltages.get(nodeId) : null;
  const connectedNames = Array.from(new Set(ninfo.pins.filter((p) => p.compType !== 'junction').map((p) => `${p.compLabel}.${p.pinLabel}`)));

  container.innerHTML = `
    <div class="inspector-section">
      <div class="inspector-title">Node ${ninfo.label}</div>
      <table class="measurement-table">
        <tr><td>Node</td><td class="val">${ninfo.label}</td></tr>
        <tr><td>Voltage (vs GND)</td><td class="val val-v">${nv !== null && nv !== undefined ? formatValue(nv, 'V', 5) : '—'}</td></tr>
        <tr><td>Connected Pins</td><td class="val">${ninfo.pins.length}</td></tr>
        <tr><td>Connected Wires</td><td class="val">${ninfo.wireIds.length}</td></tr>
      </table>
    </div>
    ${connectedNames.length > 0 ? `
      <div class="inspector-section">
        <div class="inspector-title">Connected Terminals</div>
        <div style="font-family:var(--font-mono);font-size:12px;color:var(--text-secondary);display:grid;gap:4px;">
          ${connectedNames.map((n) => `<div>• ${n}</div>`).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
