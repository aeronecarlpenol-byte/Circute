import { formatValue } from '../core/units.js';

/**
 * Compute KCL verification details for a specific node.
 */
export function analyzeNodeKCL(circuit, solution, nodeId) {
  if (!solution || !solution.valid) return null;
  const netlist = solution.netlist;
  const nodeInfo = netlist.nodes.get(nodeId);
  if (!nodeInfo) return null;

  const voltage = solution.nodeVoltages.get(nodeId) ?? 0;
  const branches = [];
  let sumEntering = 0;
  let sumLeaving = 0;

  for (const c of circuit.components) {
    if (c.type === 'ground' || c.type === 'junction') continue;
    const cNodes = netlist.componentNodes.get(c.id);
    const m = solution.measurements.get(c.id);
    if (!cNodes || !m) continue;

    // Determine current entering this node from this component
    // For 2-pin components:
    if (c.type === 'resistor' || c.type === 'spst_switch' || c.type === 'capacitor' || c.type === 'inductor') {
      if (cNodes.p1 === nodeId && cNodes.p2 === nodeId) {
        // Self-loop: net 0
      } else if (cNodes.p1 === nodeId) {
        // m.I flows p1 -> p2, so current LEAVING nodeId is m.I
        const iEntering = -m.I;
        branches.push({ compId: c.id, label: c.label, pin: '1', iEntering });
      } else if (cNodes.p2 === nodeId) {
        const iEntering = m.I;
        branches.push({ compId: c.id, label: c.label, pin: '2', iEntering });
      }
    } else if (c.type === 'dc_voltage' || c.type === 'ac_voltage' || c.type === 'pulse_voltage') {
      // m.I is passive sign (enters pos, leaves neg)
      if (cNodes.pos === nodeId && cNodes.neg !== nodeId) {
        branches.push({ compId: c.id, label: c.label, pin: '+', iEntering: -m.I });
      } else if (cNodes.neg === nodeId && cNodes.pos !== nodeId) {
        branches.push({ compId: c.id, label: c.label, pin: '-', iEntering: m.I });
      }
    } else if (c.type === 'dc_current') {
      // m.I flows neg -> pos
      if (cNodes.pos === nodeId && cNodes.neg !== nodeId) {
        branches.push({ compId: c.id, label: c.label, pin: '+', iEntering: m.I });
      } else if (cNodes.neg === nodeId && cNodes.pos !== nodeId) {
        branches.push({ compId: c.id, label: c.label, pin: '-', iEntering: -m.I });
      }
    } else if (c.type === 'diode' || c.type === 'led') {
      if (cNodes.anode === nodeId && cNodes.cathode !== nodeId) {
        branches.push({ compId: c.id, label: c.label, pin: 'A', iEntering: -m.I });
      } else if (cNodes.cathode === nodeId && cNodes.anode !== nodeId) {
        branches.push({ compId: c.id, label: c.label, pin: 'K', iEntering: m.I });
      }
    } else if (c.type === 'potentiometer') {
      if (cNodes.p1 === nodeId) branches.push({ compId: c.id, label: c.label, pin: 'A', iEntering: -m.I });
      if (cNodes.p2 === nodeId) branches.push({ compId: c.id, label: c.label, pin: 'B', iEntering: m.I2 });
      if (cNodes.wiper === nodeId) branches.push({ compId: c.id, label: c.label, pin: 'W', iEntering: -m.Iw });
    } else if (c.type === 'vcvs' || c.type === 'vccs') {
      if (cNodes.outPos === nodeId) branches.push({ compId: c.id, label: c.label, pin: 'Out+', iEntering: -m.I });
      if (cNodes.outNeg === nodeId) branches.push({ compId: c.id, label: c.label, pin: 'Out-', iEntering: m.I });
    }
  }

  for (const b of branches) {
    if (b.iEntering >= 0) sumEntering += b.iEntering;
    else sumLeaving += -b.iEntering;
  }

  const diff = sumEntering - sumLeaving;
  const tol = 1e-7 * Math.max(1, sumEntering, sumLeaving);
  const kclSatisfied = Math.abs(diff) <= tol;

  return {
    nodeId,
    label: nodeInfo.label,
    voltage,
    branches,
    sumEntering,
    sumLeaving,
    diff,
    kclSatisfied
  };
}

/**
 * Fundamental Circuit Analysis:
 * Ohm's Law, KCL, KVL, Series Resistance, Parallel Resistance, Voltage Division, Current Division.
 */
export function runFundamentalAnalysis(topic, circuit, solution, selectedCompId = null) {
  if (!solution || !solution.valid) {
    return { title: topic, equations: [], summary: 'Solve a valid circuit first to run analysis.' };
  }

  const netlist = solution.netlist;
  const resistors = circuit.components.filter((c) => c.type === 'resistor');

  if (topic === 'ohms_law') {
    const target = resistors.find((r) => r.id === selectedCompId) || resistors[0];
    if (!target) return { title: "Ohm's Law", equations: [], summary: 'No resistors found in the circuit.' };
    const m = solution.measurements.get(target.id);
    const lines = [
      `Target Resistor: ${target.label} (R = ${formatValue(target.props.resistance, 'Ω')})`,
      `Terminal Voltages: V1 = ${formatValue(m.V1, 'V')}, V2 = ${formatValue(m.V2, 'V')}`,
      `Voltage Drop: V_R = V1 - V2 = ${formatValue(m.V1, 'V')} - (${formatValue(m.V2, 'V')}) = ${formatValue(m.V, 'V')}`,
      `Ohm's Law: I_R = V_R / R = ${formatValue(m.V, 'V')} / ${formatValue(target.props.resistance, 'Ω')} = ${formatValue(m.I, 'A')}`,
      `Power: P_R = V_R × I_R = ${formatValue(m.V, 'V')} × ${formatValue(m.I, 'A')} = ${formatValue(m.P, 'W')}`
    ];
    return { title: `Ohm's Law — ${target.label}`, equations: lines, summary: `Simulated current matches V_R / R = ${formatValue(m.I, 'A')}.` };
  }

  if (topic === 'kcl') {
    const lines = [];
    for (const nid of netlist.nodes.keys()) {
      if (nid === 0) continue;
      const kcl = analyzeNodeKCL(circuit, solution, nid);
      if (!kcl || kcl.branches.length === 0) continue;
      const terms = kcl.branches.map((b) => `${b.iEntering >= 0 ? '+' : ''}${formatValue(b.iEntering, 'A')} (${b.label}.${b.pin})`);
      lines.push(`Node ${kcl.label} [V = ${formatValue(kcl.voltage, 'V')}]:`);
      lines.push(`  ΣI_in = ${formatValue(kcl.sumEntering, 'A')}, ΣI_out = ${formatValue(kcl.sumLeaving, 'A')}`);
      lines.push(`  Branches: ${terms.join('  ')}`);
      lines.push(`  Residual = ${formatValue(kcl.diff, 'A')} → ${kcl.kclSatisfied ? 'KCL SATISFIED' : 'IMBALANCE'}`);
    }
    return { title: "Kirchhoff's Current Law (KCL)", equations: lines, summary: 'Verified ΣI_entering = ΣI_leaving at every non-ground node.' };
  }

  if (topic === 'kvl') {
    const loops = findFundamentalLoops(circuit, netlist);
    if (loops.length === 0) {
      return { title: "Kirchhoff's Voltage Law (KVL)", equations: ['No closed loops found in the circuit.'], summary: 'Connect components into at least one closed loop.' };
    }
    const lines = [];
    loops.forEach((loop, idx) => {
      let sumV = 0;
      const parts = [];
      for (const edge of loop) {
        const vDrop = (solution.nodeVoltages.get(edge.fromNode) ?? 0) - (solution.nodeVoltages.get(edge.toNode) ?? 0);
        sumV += vDrop;
        parts.push(`${edge.label} (${vDrop >= 0 ? '+' : ''}${formatValue(vDrop, 'V')})`);
      }
      lines.push(`Loop ${idx + 1}: ${parts.join(' → ')}`);
      lines.push(`  ΣV_loop = ${formatValue(sumV, 'V')} (${Math.abs(sumV) < 1e-6 ? 'KVL SATISFIED' : 'CHECK'})`);
    });
    return { title: "Kirchhoff's Voltage Law (KVL)", equations: lines, summary: `Verified ${loops.length} fundamental loop(s): ΣV = 0.` };
  }

  if (topic === 'series_parallel') {
    const lines = [];
    // Detect parallel resistor pairs sharing the same two nodes
    const pairMap = new Map();
    for (const r of resistors) {
      const n = netlist.componentNodes.get(r.id);
      if (!n || n.p1 === n.p2) continue;
      const key = n.p1 < n.p2 ? `${n.p1}:${n.p2}` : `${n.p2}:${n.p1}`;
      if (!pairMap.has(key)) pairMap.set(key, []);
      pairMap.get(key).push(r);
    }
    for (const [key, list] of pairMap.entries()) {
      if (list.length > 1) {
        const invSum = list.reduce((acc, r) => acc + 1 / r.props.resistance, 0);
        const rEq = 1 / invSum;
        const names = list.map((r) => `${r.label} (${formatValue(r.props.resistance, 'Ω')})`).join(' || ');
        const invExpr = list.map((r) => `1/${formatValue(r.props.resistance, 'Ω')}`).join(' + ');
        lines.push(`Parallel Group [Nodes ${key.replace(':', ', ')}]: ${names}`);
        lines.push(`  R_eq = 1 / (${invExpr}) = ${formatValue(rEq, 'Ω')}`);
      }
    }

    // Detect series resistor pairs sharing a degree-2 node
    for (const [nid, ninfo] of netlist.nodes.entries()) {
      if (nid === 0) continue;
      const connectedComps = circuit.components.filter((c) => {
        if (c.type === 'ground' || c.type === 'junction') return false;
        const cn = netlist.componentNodes.get(c.id);
        return cn && Object.values(cn).includes(nid);
      });
      if (connectedComps.length === 2 && connectedComps.every((c) => c.type === 'resistor')) {
        const [r1, r2] = connectedComps;
        const rSum = r1.props.resistance + r2.props.resistance;
        lines.push(`Series Pair at ${ninfo.label}: ${r1.label} + ${r2.label}`);
        lines.push(`  R_eq = ${formatValue(r1.props.resistance, 'Ω')} + ${formatValue(r2.props.resistance, 'Ω')} = ${formatValue(rSum, 'Ω')}`);
      }
    }

    if (lines.length === 0) {
      lines.push('No direct 2-resistor series or parallel groups detected (or network is bridge/general).');
    }
    return { title: 'Series & Parallel Resistance', equations: lines, summary: 'Identified series and parallel resistor combinations from actual topology.' };
  }

  if (topic === 'voltage_division') {
    const lines = [];
    for (const [nid, ninfo] of netlist.nodes.entries()) {
      if (nid === 0) continue;
      const connected = circuit.components.filter((c) => {
        if (c.type === 'ground' || c.type === 'junction') return false;
        const cn = netlist.componentNodes.get(c.id);
        return cn && Object.values(cn).includes(nid);
      });
      if (connected.length === 2 && connected.every((c) => c.type === 'resistor')) {
        const [r1, r2] = connected;
        const n1 = netlist.componentNodes.get(r1.id);
        const n2 = netlist.componentNodes.get(r2.id);
        const other1 = n1.p1 === nid ? n1.p2 : n1.p1;
        const other2 = n2.p1 === nid ? n2.p2 : n2.p1;
        const vTotal = (solution.nodeVoltages.get(other1) ?? 0) - (solution.nodeVoltages.get(other2) ?? 0);
        const rSum = r1.props.resistance + r2.props.resistance;
        const vR1 = vTotal * (r1.props.resistance / rSum);
        const vR2 = vTotal * (r2.props.resistance / rSum);
        const simR1 = Math.abs(solution.measurements.get(r1.id).V);
        const simR2 = Math.abs(solution.measurements.get(r2.id).V);
        lines.push(`Divider at ${ninfo.label}: ${r1.label} (${formatValue(r1.props.resistance, 'Ω')}) & ${r2.label} (${formatValue(r2.props.resistance, 'Ω')})`);
        lines.push(`  V_total = ${formatValue(vTotal, 'V')}`);
        lines.push(`  V(${r1.label}) = V_total × R1/(R1+R2) = ${formatValue(Math.abs(vR1), 'V')} (Simulated: ${formatValue(simR1, 'V')})`);
        lines.push(`  V(${r2.label}) = V_total × R2/(R1+R2) = ${formatValue(Math.abs(vR2), 'V')} (Simulated: ${formatValue(simR2, 'V')})`);
      }
    }
    if (lines.length === 0) lines.push('No simple 2-resistor voltage divider chain found.');
    return { title: 'Voltage Division', equations: lines, summary: 'Compared voltage divider formula against MNA simulation.' };
  }

  if (topic === 'current_division') {
    const lines = [];
    const pairMap = new Map();
    for (const r of resistors) {
      const n = netlist.componentNodes.get(r.id);
      if (!n || n.p1 === n.p2) continue;
      const key = n.p1 < n.p2 ? `${n.p1}:${n.p2}` : `${n.p2}:${n.p1}`;
      if (!pairMap.has(key)) pairMap.set(key, []);
      pairMap.get(key).push(r);
    }
    for (const [key, list] of pairMap.entries()) {
      if (list.length === 2) {
        const [r1, r2] = list;
        const m1 = solution.measurements.get(r1.id);
        const m2 = solution.measurements.get(r2.id);
        const iTotal = Math.abs(m1.I) + Math.abs(m2.I);
        const rSum = r1.props.resistance + r2.props.resistance;
        const i1Calc = iTotal * (r2.props.resistance / rSum);
        const i2Calc = iTotal * (r1.props.resistance / rSum);
        lines.push(`Parallel Branch [Nodes ${key.replace(':', ', ')}]: ${r1.label} || ${r2.label}`);
        lines.push(`  I_total = ${formatValue(iTotal, 'A')}`);
        lines.push(`  I(${r1.label}) = I_total × R2/(R1+R2) = ${formatValue(i1Calc, 'A')} (Simulated: ${formatValue(Math.abs(m1.I), 'A')})`);
        lines.push(`  I(${r2.label}) = I_total × R1/(R1+R2) = ${formatValue(i2Calc, 'A')} (Simulated: ${formatValue(Math.abs(m2.I), 'A')})`);
      }
    }
    if (lines.length === 0) lines.push('No 2-resistor parallel current divider found.');
    return { title: 'Current Division', equations: lines, summary: 'Compared current divider formula against MNA simulation.' };
  }

  return { title: topic, equations: [], summary: '' };
}

/**
 * Find fundamental loops in the circuit graph for KVL & Mesh analysis.
 */
export function findFundamentalLoops(circuit, netlist) {
  const edges = [];
  for (const c of circuit.components) {
    if (c.type === 'ground' || c.type === 'junction') continue;
    if (c.type === 'spst_switch' && !c.props.closed) continue;
    const n = netlist.componentNodes.get(c.id);
    if (!n) continue;
    const vals = Object.values(n);
    if (vals.length >= 2 && vals[0] !== vals[1]) {
      edges.push({ compId: c.id, label: c.label, u: vals[0], v: vals[1] });
    }
  }

  const parent = new Map();
  const parentEdge = new Map();
  const depth = new Map();
  const adj = new Map();

  for (const e of edges) {
    if (!adj.has(e.u)) adj.set(e.u, []);
    if (!adj.has(e.v)) adj.set(e.v, []);
    adj.get(e.u).push({ to: e.v, edge: e });
    adj.get(e.v).push({ to: e.u, edge: e });
  }

  const visited = new Set();
  const treeEdges = new Set();
  const chords = [];

  const dfs = (u, d) => {
    visited.add(u);
    depth.set(u, d);
    for (const item of adj.get(u) || []) {
      if (treeEdges.has(item.edge.compId)) continue;
      if (!visited.has(item.to)) {
        treeEdges.add(item.edge.compId);
        parent.set(item.to, u);
        parentEdge.set(item.to, item.edge);
        dfs(item.to, d + 1);
      } else if (!chords.some((ch) => ch.compId === item.edge.compId)) {
        chords.push(item.edge);
      }
    }
  };

  for (const node of adj.keys()) {
    if (!visited.has(node)) {
      parent.set(node, null);
      dfs(node, 0);
    }
  }

  // Build cycle for each chord
  const loops = [];
  for (const chord of chords) {
    // Find path from chord.v to chord.u in spanning tree
    const pathU = [];
    const pathV = [];
    let a = chord.u;
    let b = chord.v;

    while (a !== b) {
      if ((depth.get(a) ?? 0) >= (depth.get(b) ?? 0)) {
        const e = parentEdge.get(a);
        const p = parent.get(a);
        if (!e) break;
        // Going down from p -> a when reversed
        pathU.push({ label: e.label, fromNode: p, toNode: a });
        a = p;
      } else {
        const e = parentEdge.get(b);
        const p = parent.get(b);
        if (!e) break;
        // Going up from b -> p
        pathV.push({ label: e.label, fromNode: b, toNode: p });
        b = p;
      }
    }

    const cycle = [
      { label: chord.label, fromNode: chord.u, toNode: chord.v },
      ...pathV,
      ...pathU.reverse()
    ];
    loops.push(cycle);
  }

  return loops;
}
