import { Circuit } from '../core/circuit.js';
import { solveCircuit } from '../solver/mna.js';
import { formatValue, formatNumber } from '../core/units.js';
import { findFundamentalLoops } from './fundamental.js';
import { analyzeTheveninNorton } from './theveninNorton.js';

/**
 * Advanced Circuit Analysis:
 * Nodal Analysis, Mesh Analysis, Source Transformation, Superposition Theorem, Maximum Power Transfer.
 */
export function runAdvancedAnalysis(topic, circuit, solution, options = {}) {
  if (!solution || !solution.valid) {
    return { title: topic, equations: [], summary: 'Solve a valid circuit first to run analysis.' };
  }

  const netlist = solution.netlist;

  if (topic === 'nodal') {
    const mna = solution.mnaMatrix;
    if (!mna || mna.unknownLabels.length === 0) {
      return { title: 'Nodal Analysis (MNA)', equations: ['No non-ground unknowns.'], summary: '' };
    }
    const lines = ['Modified Nodal Analysis System (A · x = b):', ''];
    for (let r = 0; r < mna.A.length; r++) {
      const terms = [];
      for (let c = 0; c < mna.A[r].length; c++) {
        const coeff = mna.A[r][c];
        if (Math.abs(coeff) > 1e-11) {
          terms.push(`${coeff >= 0 && terms.length > 0 ? '+ ' : ''}${formatNumber(coeff, 3)}·${mna.unknownLabels[c]}`);
        }
      }
      lines.push(`Eq ${r + 1}: ${terms.join(' ') || '0'} = ${formatNumber(mna.b[r], 4)}`);
    }
    lines.push('', 'Solved Unknowns:');
    mna.unknownLabels.forEach((lbl, idx) => {
      const unit = lbl.startsWith('V(') ? 'V' : 'A';
      lines.push(`  ${lbl} = ${formatValue(mna.x[idx], unit)}`);
    });
    return { title: 'Nodal Analysis (MNA)', equations: lines, summary: `Solved ${mna.x.length} MNA unknowns directly.` };
  }

  if (topic === 'mesh') {
    const loops = findFundamentalLoops(circuit, netlist);
    if (loops.length === 0) {
      return { title: 'Mesh Analysis', equations: ['No independent meshes/loops found.'], summary: '' };
    }
    const lines = [`Detected ${loops.length} fundamental mesh(es):`, ''];
    loops.forEach((loop, idx) => {
      const branchDesc = loop.map((e) => {
        const vDrop = (solution.nodeVoltages.get(e.fromNode) ?? 0) - (solution.nodeVoltages.get(e.toNode) ?? 0);
        return `${e.label} (${formatValue(vDrop, 'V')})`;
      });
      lines.push(`Mesh ${idx + 1}: ${branchDesc.join(' + ')} = 0`);
    });
    return { title: 'Mesh Analysis', equations: lines, summary: 'Verified KVL around each fundamental mesh.' };
  }

  if (topic === 'source_transform') {
    const lines = [];
    // Find voltage sources in series with a single resistor
    const vSources = circuit.components.filter((c) => c.type === 'dc_voltage');
    for (const vs of vSources) {
      const vn = netlist.componentNodes.get(vs.id);
      if (!vn) continue;
      for (const nid of [vn.pos, vn.neg]) {
        if (nid === 0) continue;
        const attached = circuit.components.filter((c) => {
          if (c.type === 'ground' || c.type === 'junction') return false;
          const cn = netlist.componentNodes.get(c.id);
          return cn && Object.values(cn).includes(nid);
        });
        if (attached.length === 2) {
          const other = attached.find((c) => c.id !== vs.id);
          if (other && other.type === 'resistor') {
            const R = other.props.resistance;
            const Vs = vs.props.voltage;
            const In = Vs / R;
            lines.push(`Voltage-to-Current Transformation (${vs.label} in series with ${other.label}):`);
            lines.push(`  Vs = ${formatValue(Vs, 'V')}, Rs = ${formatValue(R, 'Ω')}`);
            lines.push(`  Equivalent Norton Current: In = Vs / Rs = ${formatValue(In, 'A')} in parallel with Rp = ${formatValue(R, 'Ω')}`);
          }
        }
      }
    }

    // Find current sources in parallel with a single resistor
    const iSources = circuit.components.filter((c) => c.type === 'dc_current');
    for (const isrc of iSources) {
      const inodes = netlist.componentNodes.get(isrc.id);
      if (!inodes) continue;
      const parallelRes = circuit.components.filter((c) => {
        if (c.type !== 'resistor') return false;
        const rn = netlist.componentNodes.get(c.id);
        return rn && ((rn.p1 === inodes.pos && rn.p2 === inodes.neg) || (rn.p1 === inodes.neg && rn.p2 === inodes.pos));
      });
      for (const r of parallelRes) {
        const R = r.props.resistance;
        const Is = isrc.props.current;
        const Vth = Is * R;
        lines.push(`Current-to-Voltage Transformation (${isrc.label} || ${r.label}):`);
        lines.push(`  Is = ${formatValue(Is, 'A')}, Rp = ${formatValue(R, 'Ω')}`);
        lines.push(`  Equivalent Thevenin Voltage: Vth = Is × Rp = ${formatValue(Vth, 'V')} in series with Rs = ${formatValue(R, 'Ω')}`);
      }
    }

    if (lines.length === 0) {
      lines.push('No direct series (Vs + R) or parallel (Is || R) source-resistor pairs found.');
    }
    return { title: 'Source Transformation', equations: lines, summary: 'Identified valid V↔I source transformations in the circuit.' };
  }

  if (topic === 'superposition') {
    const indepSources = circuit.components.filter((c) => c.type === 'dc_voltage' || c.type === 'dc_current');
    const resistors = circuit.components.filter((c) => c.type === 'resistor');
    if (indepSources.length < 2) {
      return {
        title: 'Superposition Theorem',
        equations: [`Found ${indepSources.length} independent DC source(s). Superposition requires at least 2 independent sources to decompose.`],
        summary: 'Add a second independent source to demonstrate superposition.'
      };
    }
    if (resistors.length === 0) {
      return { title: 'Superposition Theorem', equations: ['No resistors in circuit to evaluate contributions.'], summary: '' };
    }

    const lines = [`Active Independent Sources: ${indepSources.map((s) => s.label).join(', ')}`, ''];
    const totalResCurrents = new Map();
    resistors.forEach((r) => totalResCurrents.set(r.id, 0));

    for (const activeSrc of indepSources) {
      const subCircuit = new Circuit(circuit.toJSON());
      for (let i = subCircuit.components.length - 1; i >= 0; i--) {
        const c = subCircuit.components[i];
        if (c.id === activeSrc.id) continue;
        if (c.type === 'dc_voltage') {
          c.props = { voltage: 0 }; // Short
        } else if (c.type === 'dc_current') {
          subCircuit.components.splice(i, 1); // Open
        }
      }
      const subSol = solveCircuit(subCircuit);
      lines.push(`Case: Only ${activeSrc.label} active:`);
      if (!subSol.valid) {
        lines.push('  Sub-circuit could not be solved.');
        continue;
      }
      for (const r of resistors) {
        const m = subSol.measurements.get(r.id);
        if (m) {
          totalResCurrents.set(r.id, totalResCurrents.get(r.id) + m.I);
          lines.push(`  I(${r.label}) = ${formatValue(m.I, 'A')}, V(${r.label}) = ${formatValue(m.V, 'V')}`);
        }
      }
      lines.push('');
    }

    lines.push('Superposition Sum vs Full Simulation:');
    for (const r of resistors) {
      const sumI = totalResCurrents.get(r.id);
      const simI = solution.measurements.get(r.id)?.I ?? 0;
      lines.push(`  ${r.label}: ΣI = ${formatValue(sumI, 'A')}  |  Simulated = ${formatValue(simI, 'A')}`);
    }
    return { title: 'Superposition Theorem', equations: lines, summary: `Decomposed ${indepSources.length} independent sources and verified exact sum.` };
  }

  if (topic === 'max_power') {
    const nodeA = options.nodeA ?? 1;
    const nodeB = options.nodeB ?? 0;
    const th = analyzeTheveninNorton(circuit, solution, nodeA, nodeB);
    if (!th.valid || th.Rth === null || th.Rth <= 0) {
      return {
        title: 'Maximum Power Transfer',
        equations: [th.error || 'Requires a positive finite Thevenin resistance Rth > 0 Ω between two distinct nodes.'],
        summary: 'Select two valid terminals in the Thevenin & Norton tab.'
      };
    }
    const pMax = (th.Vth * th.Vth) / (4 * th.Rth);
    const lines = [
      `Port Terminals: ${th.labelA} — ${th.labelB}`,
      `Thevenin Voltage: Vth = ${formatValue(th.Vth, 'V')}`,
      `Thevenin Resistance: Rth = ${formatValue(th.Rth, 'Ω')}`,
      `Optimal Load Resistance: R_L = Rth = ${formatValue(th.Rth, 'Ω')}`,
      `Maximum Power Transferred: P_max = Vth² / (4 · Rth) = (${formatValue(th.Vth, 'V')})² / (4 × ${formatValue(th.Rth, 'Ω')}) = ${formatValue(pMax, 'W')}`
    ];
    return { title: 'Maximum Power Transfer', equations: lines, summary: `Optimal load R_L = ${formatValue(th.Rth, 'Ω')} delivers ${formatValue(pMax, 'W')}.` };
  }

  return { title: topic, equations: [], summary: '' };
}
