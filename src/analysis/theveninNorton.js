import { Circuit } from '../core/circuit.js';
import { solveCircuit } from '../solver/mna.js';
import { formatValue } from '../core/units.js';

/**
 * Compute Thevenin and Norton equivalents between two selected nodes (nodeA, nodeB).
 * Supports independent and dependent sources (VCVS, VCCS).
 */
export function analyzeTheveninNorton(circuit, solution, nodeA, nodeB) {
  if (!solution || !solution.valid) {
    return { valid: false, error: 'Circuit must be valid and solved before computing Thevenin/Norton equivalents.' };
  }
  if (nodeA === undefined || nodeB === undefined || nodeA === nodeB) {
    return { valid: false, error: 'Select two distinct electrical nodes (Terminal A and Terminal B).' };
  }

  const netlist = solution.netlist;
  const infoA = netlist.nodes.get(nodeA);
  const infoB = netlist.nodes.get(nodeB);
  if (!infoA || !infoB || infoA.points.length === 0 || infoB.points.length === 0) {
    return { valid: false, error: 'Selected nodes do not exist in the current netlist.' };
  }

  const ptA = infoA.points[0];
  const ptB = infoB.points[0];

  // Step 1: Open-circuit voltage Vth = V(A) - V(B)
  const vA = solution.nodeVoltages.get(nodeA) ?? 0;
  const vB = solution.nodeVoltages.get(nodeB) ?? 0;
  const Vth = vA - vB;

  // Step 2: Equivalent resistance Rth by deactivating independent sources & applying 1 A test source
  const deactCircuit = new Circuit(circuit.toJSON());
  const deactivatedLabels = [];
  const keptDependentLabels = [];

  for (let i = deactCircuit.components.length - 1; i >= 0; i--) {
    const c = deactCircuit.components[i];
    if (c.type === 'dc_voltage' || c.type === 'ac_voltage' || c.type === 'pulse_voltage') {
      // Replace independent voltage source with 0 V short
      c.type = 'dc_voltage';
      c.props = { voltage: 0 };
      deactivatedLabels.push(`${c.label} → Short (0 V)`);
    } else if (c.type === 'dc_current') {
      // Remove independent current source (open circuit)
      deactivatedLabels.push(`${c.label} → Open (0 A)`);
      deactCircuit.components.splice(i, 1);
    } else if (c.type === 'vcvs' || c.type === 'vccs') {
      keptDependentLabels.push(c.label);
    }
  }

  // Attach 1 A test current source from B (neg) to A (pos)
  const testCurrent = deactCircuit.addComponent('dc_current', 90000, 90000, 0, { current: 1 }, 'I_test', false);
  // dc_current pins at rotation 0: pos = (90000, 89960), neg = (90000, 90040)
  deactCircuit.wires.push(
    { id: 'wt_a', x1: ptA.x, y1: ptA.y, x2: 90000, y2: 89960 },
    { id: 'wt_b', x1: ptB.x, y1: ptB.y, x2: 90000, y2: 90040 }
  );

  const rthSol = solveCircuit(deactCircuit);
  let Rth = null;
  let rthError = null;
  if (rthSol.valid) {
    const rthNet = rthSol.netlist;
    const nA = rthNet.pointKey(ptA.x, ptA.y);
    const nB = rthNet.pointKey(ptB.x, ptB.y);
    // Find nodeIds for ptA and ptB
    let idA = null;
    let idB = null;
    for (const [nid, ninfo] of rthNet.nodes.entries()) {
      if (ninfo.points.some((p) => p.key === nA)) idA = nid;
      if (ninfo.points.some((p) => p.key === nB)) idB = nid;
    }
    const vtA = rthSol.nodeVoltages.get(idA) ?? 0;
    const vtB = rthSol.nodeVoltages.get(idB) ?? 0;
    Rth = (vtA - vtB) / 1.0; // V_test / 1 A
  } else {
    rthError = 'Could not determine Rth (open or singular deactivated network).';
  }

  // Step 3: Short-circuit current In from A to B
  const scCircuit = new Circuit(circuit.toJSON());
  scCircuit.addComponent('dc_voltage', 90000, 90000, 0, { voltage: 0 }, 'V_short', false);
  // dc_voltage pins at rotation 0: pos = (90000, 89960), neg = (90000, 90040)
  scCircuit.wires.push(
    { id: 'ws_a', x1: ptA.x, y1: ptA.y, x2: 90000, y2: 89960 },
    { id: 'ws_b', x1: ptB.x, y1: ptB.y, x2: 90000, y2: 90040 }
  );
  const scSol = solveCircuit(scCircuit);
  let In = null;
  if (scSol.valid) {
    const scComp = scCircuit.components.find((c) => c.label === 'V_short');
    const m = scComp ? scSol.measurements.get(scComp.id) : null;
    // MNA passive sign: I enters pos (A) and leaves neg (B), so I_short(A->B) = m.I
    if (m) In = m.I;
  } else if (Rth !== null && Math.abs(Rth) > 1e-12) {
    In = Vth / Rth;
  }

  const labelA = infoA.label;
  const labelB = infoB.label;

  const steps = [
    `1. Selected terminals: A = ${labelA}, B = ${labelB}`,
    `2. Open-circuit voltage: Vth = V(${labelA}) - V(${labelB}) = ${formatValue(vA, 'V')} - (${formatValue(vB, 'V')}) = ${formatValue(Vth, 'V')}`,
    `3. Deactivate independent sources: ${deactivatedLabels.length > 0 ? deactivatedLabels.join(', ') : 'None'}`,
    `   Dependent sources kept active: ${keptDependentLabels.length > 0 ? keptDependentLabels.join(', ') : 'None'}`,
    Rth !== null
      ? `4. Apply 1 A test source (B → A): Rth = Rn = V_test / 1 A = ${formatValue(Rth, 'Ω')}`
      : `4. Rth calculation: ${rthError}`,
    In !== null
      ? `5. Short-circuit current (A → B): In = ${formatValue(In, 'A')}`
      : `5. Short-circuit current: Indeterminate (0 Ω short across ideal source)`
  ];

  return {
    valid: true,
    nodeA,
    nodeB,
    labelA,
    labelB,
    Vth,
    Rth,
    Rn: Rth,
    In,
    steps
  };
}
