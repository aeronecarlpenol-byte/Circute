import { formatValue } from '../core/units.js';
import { analyzePower } from '../analysis/power.js';
import { runFundamentalAnalysis } from '../analysis/fundamental.js';
import { runAdvancedAnalysis } from '../analysis/advanced.js';
import { analyzeTheveninNorton } from '../analysis/theveninNorton.js';

const ANALYSIS_TOPICS = [
  { group: 'Fundamental', id: 'ohms_law', label: "Ohm's Law", kind: 'fundamental' },
  { group: 'Fundamental', id: 'kcl', label: "Kirchhoff's Current Law", kind: 'fundamental' },
  { group: 'Fundamental', id: 'kvl', label: "Kirchhoff's Voltage Law", kind: 'fundamental' },
  { group: 'Fundamental', id: 'series_parallel', label: 'Series & Parallel R', kind: 'fundamental' },
  { group: 'Fundamental', id: 'voltage_division', label: 'Voltage Division', kind: 'fundamental' },
  { group: 'Fundamental', id: 'current_division', label: 'Current Division', kind: 'fundamental' },
  { group: 'Advanced', id: 'nodal', label: 'Nodal Analysis (MNA)', kind: 'advanced' },
  { group: 'Advanced', id: 'mesh', label: 'Mesh Analysis', kind: 'advanced' },
  { group: 'Advanced', id: 'source_transform', label: 'Source Transformation', kind: 'advanced' },
  { group: 'Advanced', id: 'superposition', label: 'Superposition Theorem', kind: 'advanced' },
  { group: 'Advanced', id: 'max_power', label: 'Maximum Power Transfer', kind: 'advanced' }
];

export function renderBottomPanel(container, activeTab, state, callbacks) {
  const { circuit, solution, selection, analysisTopic, theveninNodes } = state;

  if (activeTab === 'results') {
    renderResultsTab(container, circuit, solution, callbacks);
  } else if (activeTab === 'diagnostics') {
    renderDiagnosticsTab(container, solution, callbacks);
  } else if (activeTab === 'power') {
    renderPowerTab(container, circuit, solution);
  } else if (activeTab === 'analysis') {
    renderAnalysisTab(container, circuit, solution, selection, analysisTopic, theveninNodes, callbacks);
  } else if (activeTab === 'thevenin') {
    renderTheveninTab(container, circuit, solution, theveninNodes, callbacks);
  }
}

function renderResultsTab(container, circuit, solution, callbacks) {
  if (!solution || !solution.valid) {
    container.innerHTML = `<p style="color:var(--text-muted)">Circuit is not solved yet. Check Diagnostics for errors.</p>`;
    return;
  }

  const rows = [];
  for (const c of circuit.components) {
    if (c.type === 'ground' || c.type === 'junction') continue;
    const m = solution.measurements.get(c.id);
    if (!m) continue;
    rows.push({ comp: c, m });
  }

  if (rows.length === 0) {
    container.innerHTML = `<p style="color:var(--text-muted)">Place components and connect them to view live electrical measurements.</p>`;
    return;
  }

  container.innerHTML = `
    <table class="measurement-table">
      <thead>
        <tr>
          <th>Component</th>
          <th>Type</th>
          <th style="text-align:right">Value</th>
          <th style="text-align:right">V1</th>
          <th style="text-align:right">V2</th>
          <th style="text-align:right">Voltage Drop (V)</th>
          <th style="text-align:right">Current (I)</th>
          <th style="text-align:right">Power (P)</th>
          <th style="text-align:right">Direction</th>
        </tr>
      </thead>
      <tbody>
        ${rows.map(({ comp, m }) => `
          <tr data-pick-comp="${comp.id}" style="cursor:pointer">
            <td><strong>${comp.label}</strong></td>
            <td style="color:var(--text-muted)">${comp.type}</td>
            <td class="val">${m.R !== undefined ? formatValue(m.R, 'Ω', 4) : '—'}</td>
            <td class="val val-v">${m.V1 !== undefined ? formatValue(m.V1, 'V', 4) : '—'}</td>
            <td class="val val-v">${m.V2 !== undefined ? formatValue(m.V2, 'V', 4) : '—'}</td>
            <td class="val val-v">${m.V !== undefined ? formatValue(m.V, 'V', 4) : '—'}</td>
            <td class="val val-i">${m.I !== undefined ? formatValue(m.I, 'A', 4) : '—'}</td>
            <td class="val val-p">${m.P !== undefined ? formatValue(m.P, 'W', 4) : '—'}</td>
            <td class="val" style="color:var(--text-secondary)">${m.direction || '—'}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  container.querySelectorAll('[data-pick-comp]').forEach((tr) => {
    tr.addEventListener('click', () => callbacks.onSelect({ kind: 'component', id: tr.dataset.pickComp }));
  });
}

function renderDiagnosticsTab(container, solution, callbacks) {
  const diags = solution?.diagnostics || [];
  if (diags.length === 0) {
    container.innerHTML = `
      <div class="diag-item info">
        <div>
          <div class="diag-title" style="color:var(--color-success)">All checks passed</div>
          <div class="diag-desc">No topological, component value, or MNA matrix issues detected.</div>
        </div>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="diag-list">
      ${diags.map((d) => `
        <div class="diag-item ${d.severity}">
          <div>
            <div class="diag-title">${d.title}</div>
            <div class="diag-desc">${d.message}</div>
            ${d.fix ? `<div class="diag-fix">Fix: ${d.fix}</div>` : ''}
          </div>
          ${d.compId ? `<button class="btn btn-sm" data-focus-comp="${d.compId}">Select</button>` : ''}
          ${!d.compId && d.wireId ? `<button class="btn btn-sm" data-focus-wire="${d.wireId}">Select Wire</button>` : ''}
          ${!d.compId && !d.wireId && d.nodeId !== undefined ? `<button class="btn btn-sm" data-focus-node="${d.nodeId}">Select Node</button>` : ''}
        </div>
      `).join('')}
    </div>
  `;

  container.querySelectorAll('[data-focus-comp]').forEach((btn) => {
    btn.addEventListener('click', () => callbacks.onSelect({ kind: 'component', id: btn.dataset.focusComp }));
  });
  container.querySelectorAll('[data-focus-wire]').forEach((btn) => {
    btn.addEventListener('click', () => callbacks.onSelect({ kind: 'wire', id: btn.dataset.focusWire }));
  });
  container.querySelectorAll('[data-focus-node]').forEach((btn) => {
    btn.addEventListener('click', () => callbacks.onSelect({ kind: 'node', id: Number(btn.dataset.focusNode) }));
  });
}

function renderPowerTab(container, circuit, solution) {
  const power = analyzePower(circuit, solution);
  if (!power.valid) {
    container.innerHTML = `<p style="color:var(--text-muted)">Solve a valid circuit to view power conservation analysis.</p>`;
    return;
  }

  container.innerHTML = `
    <div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:10px;align-items:center;">
      <div class="status-badge">Total Supplied: <strong style="color:var(--color-success)">${formatValue(power.totalSupplied, 'W', 5)}</strong></div>
      <div class="status-badge">Total Absorbed: <strong style="color:var(--color-power)">${formatValue(power.totalAbsorbed, 'W', 5)}</strong></div>
      <div class="status-badge">ΣP Balance: <strong>${formatValue(power.netSum, 'W', 4)}</strong></div>
      <span class="tab-badge ${power.balanced ? 'success' : 'error'}">${power.balanced ? 'ΣP = 0 VERIFIED' : 'IMBALANCE'}</span>
    </div>
    <table class="measurement-table">
      <thead>
        <tr>
          <th>Component</th>
          <th style="text-align:right">Voltage</th>
          <th style="text-align:right">Current</th>
          <th style="text-align:right">Power (Passive Sign)</th>
          <th style="text-align:right">Role</th>
        </tr>
      </thead>
      <tbody>
        ${power.items.map((it) => `
          <tr>
            <td><strong>${it.label}</strong></td>
            <td class="val val-v">${formatValue(it.V, 'V', 4)}</td>
            <td class="val val-i">${formatValue(it.I, 'A', 4)}</td>
            <td class="val val-p">${formatValue(it.P, 'W', 5)}</td>
            <td class="val" style="color:${it.role === 'Supplied' ? 'var(--color-success)' : 'var(--color-power)'}">${it.role}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;
}

function renderAnalysisTab(container, circuit, solution, selection, activeTopic, theveninNodes, callbacks) {
  const topicDef = ANALYSIS_TOPICS.find((t) => t.id === activeTopic) || ANALYSIS_TOPICS[0];
  const selectedCompId = selection?.kind === 'component' ? selection.id : null;

  const result = topicDef.kind === 'fundamental'
    ? runFundamentalAnalysis(topicDef.id, circuit, solution, selectedCompId)
    : runAdvancedAnalysis(topicDef.id, circuit, solution, theveninNodes);

  container.innerHTML = `
    <div class="analysis-layout">
      <div class="analysis-menu">
        ${ANALYSIS_TOPICS.map((t) => `
          <button class="analysis-menu-btn ${t.id === topicDef.id ? 'active' : ''}" data-topic="${t.id}">
            ${t.label}
          </button>
        `).join('')}
      </div>
      <div class="analysis-output">
        <div style="font-weight:600;font-size:13px;margin-bottom:4px;">${result.title}</div>
        <div style="color:var(--text-secondary);margin-bottom:6px;">${result.summary || ''}</div>
        <div class="equation-box">${result.equations.length > 0 ? result.equations.join('\n') : 'No data available.'}</div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-topic]').forEach((btn) => {
    btn.addEventListener('click', () => callbacks.onChangeAnalysisTopic(btn.dataset.topic));
  });
}

function renderTheveninTab(container, circuit, solution, theveninNodes, callbacks) {
  if (!solution || !solution.valid) {
    container.innerHTML = `<p style="color:var(--text-muted)">Solve a valid circuit first to compute Thevenin &amp; Norton equivalents.</p>`;
    return;
  }

  const nodes = Array.from(solution.netlist.nodes.values());
  if (nodes.length < 2) {
    container.innerHTML = `<p style="color:var(--text-muted)">At least 2 electrical nodes are required.</p>`;
    return;
  }

  const nodeA = nodes.some((n) => n.id === theveninNodes.nodeA) ? theveninNodes.nodeA : (nodes.find((n) => n.id !== 0)?.id ?? nodes[0].id);
  const nodeB = nodes.some((n) => n.id === theveninNodes.nodeB) ? theveninNodes.nodeB : (nodes.find((n) => n.id === 0)?.id ?? nodes[1].id);

  const res = analyzeTheveninNorton(circuit, solution, nodeA, nodeB);

  container.innerHTML = `
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px;">
      <label style="font-size:12px;">Terminal A:
        <select id="th-node-a" class="select-field">
          ${nodes.map((n) => `<option value="${n.id}" ${n.id === nodeA ? 'selected' : ''}>${n.label}</option>`).join('')}
        </select>
      </label>
      <label style="font-size:12px;">Terminal B:
        <select id="th-node-b" class="select-field">
          ${nodes.map((n) => `<option value="${n.id}" ${n.id === nodeB ? 'selected' : ''}>${n.label}</option>`).join('')}
        </select>
      </label>
      ${res.valid ? `
        <div class="status-badge">Vth = <strong style="color:var(--color-voltage)">${formatValue(res.Vth, 'V', 5)}</strong></div>
        <div class="status-badge">Rth = Rn = <strong>${res.Rth !== null ? formatValue(res.Rth, 'Ω', 5) : '—'}</strong></div>
        <div class="status-badge">In = <strong style="color:var(--color-current)">${res.In !== null ? formatValue(res.In, 'A', 5) : '—'}</strong></div>
      ` : ''}
    </div>
    ${res.valid
      ? `<div class="equation-box">${res.steps.join('\n')}</div>`
      : `<p style="color:var(--color-warning)">${res.error}</p>`}
  `;

  const selA = container.querySelector('#th-node-a');
  const selB = container.querySelector('#th-node-b');
  selA?.addEventListener('change', () => callbacks.onChangeTheveninNodes(Number(selA.value), Number(selB.value)));
  selB?.addEventListener('change', () => callbacks.onChangeTheveninNodes(Number(selA.value), Number(selB.value)));
}
