import { solveLinearSystem } from './linearAlgebra.js';
import { runPreSolveDiagnostics } from './diagnostics.js';
import { getComponentPins } from '../core/components.js';

const VT = 0.02585; // Thermal voltage at 300K (V)
const GMIN = 1e-12; // Minimum conductance for numerical stability

/**
 * Evaluate instantaneous voltage for time-varying sources at time t.
 */
export function getSourceVoltageAtTime(comp, t = 0, isTransient = false) {
  if (comp.type === 'dc_voltage') {
    return comp.props.voltage ?? 0;
  }
  if (comp.type === 'ac_voltage') {
    const offset = comp.props.offset ?? 0;
    if (!isTransient) return offset;
    const amp = comp.props.amplitude ?? 0;
    const freq = comp.props.frequency ?? 60;
    const phase = comp.props.phase ?? 0;
    return offset + amp * Math.sin(2 * Math.PI * freq * t + phase);
  }
  if (comp.type === 'pulse_voltage') {
    const vLow = comp.props.vLow ?? 0;
    const vHigh = comp.props.vHigh ?? 5;
    if (!isTransient) return vLow;
    const freq = comp.props.frequency ?? 100;
    const duty = comp.props.duty ?? 0.5;
    const period = 1 / Math.max(freq, 1e-6);
    const phase = (t % period) / period;
    return phase < duty ? vHigh : vLow;
  }
  return 0;
}

/**
 * Solve a Circuit using Modified Nodal Analysis (MNA).
 * Completely independent of UI and rendering.
 *
 * @param {import('../core/circuit.js').Circuit} circuit
 * @param {object} options
 * @param {boolean} [options.isTransient=false]
 * @param {number} [options.time=0]
 * @param {number} [options.dt=1e-4]
 * @param {Map<string, object>} [options.prevState=null] Previous transient state for C and L
 * @param {object} [options.netlist=null] Optional pre-extracted netlist
 */
export function solveCircuit(circuit, options = {}) {
  const {
    isTransient = false,
    time = 0,
    dt = 1e-4,
    prevState = null
  } = options;

  const netlist = options.netlist || circuit.extractNetlist();
  const { diagnostics, hasFatal } = runPreSolveDiagnostics(circuit, netlist);

  if (hasFatal) {
    return {
      valid: false,
      diagnostics,
      netlist,
      nodeVoltages: new Map(),
      measurements: new Map(),
      wireCurrents: new Map(),
      mnaMatrix: null
    };
  }

  // Collect all non-ground nodes that actually participate in active components
  // (or exist in netlist)
  const nonGroundNodes = [];
  for (const nid of netlist.nodes.keys()) {
    if (nid !== 0) nonGroundNodes.push(nid);
  }
  nonGroundNodes.sort((a, b) => a - b);

  const nodeToIdx = new Map();
  nonGroundNodes.forEach((nid, idx) => nodeToIdx.set(nid, idx));
  const numNodes = nonGroundNodes.length;

  // Identify components that require an extra MNA branch current row
  // (Voltage sources and VCVS)
  const vSourceComps = [];
  const nonlinearComps = [];

  for (const c of circuit.components) {
    if (['dc_voltage', 'ac_voltage', 'pulse_voltage', 'vcvs'].includes(c.type)) {
      vSourceComps.push(c);
    } else if (c.type === 'diode' || c.type === 'led') {
      nonlinearComps.push(c);
    }
  }

  const numVSources = vSourceComps.length;
  const dim = numNodes + numVSources;

  if (dim === 0) {
    return {
      valid: true,
      diagnostics,
      netlist,
      nodeVoltages: new Map([[0, 0]]),
      measurements: new Map(),
      wireCurrents: new Map(),
      mnaMatrix: { A: [], b: [], x: [], unknownLabels: [] }
    };
  }

  const unknownLabels = [
    ...nonGroundNodes.map((nid) => `V(N${nid})`),
    ...vSourceComps.map((c) => `I(${c.label})`)
  ];

  // Helper to build & stamp linear + linearized nonlinear system
  const buildAndSolve = (vdEstimates) => {
    const A = Array.from({ length: dim }, () => new Array(dim).fill(0));
    const b = new Array(dim).fill(0);

    const stampG = (n1, n2, g) => {
      if (n1 !== 0 && nodeToIdx.has(n1)) {
        const i = nodeToIdx.get(n1);
        A[i][i] += g;
        if (n2 !== 0 && nodeToIdx.has(n2)) {
          A[i][nodeToIdx.get(n2)] -= g;
        }
      }
      if (n2 !== 0 && nodeToIdx.has(n2)) {
        const j = nodeToIdx.get(n2);
        A[j][j] += g;
        if (n1 !== 0 && nodeToIdx.has(n1)) {
          A[j][nodeToIdx.get(n1)] -= g;
        }
      }
    };

    const stampI = (fromNode, toNode, current) => {
      // Current leaves fromNode, enters toNode
      if (fromNode !== 0 && nodeToIdx.has(fromNode)) {
        b[nodeToIdx.get(fromNode)] -= current;
      }
      if (toNode !== 0 && nodeToIdx.has(toNode)) {
        b[nodeToIdx.get(toNode)] += current;
      }
    };

    // Add tiny GMIN to all non-ground nodes to prevent floating-node singularity if only warnings exist
    for (let i = 0; i < numNodes; i++) {
      A[i][i] += GMIN;
    }

    // Stamp passive & source components
    for (const c of circuit.components) {
      const nodes = netlist.componentNodes.get(c.id);
      if (!nodes) continue;

      if (c.type === 'resistor') {
        const g = 1 / c.props.resistance;
        stampG(nodes.p1, nodes.p2, g);
      } else if (c.type === 'potentiometer') {
        const totalR = c.props.resistance;
        const pos = Math.min(0.999, Math.max(0.001, c.props.position ?? 0.5));
        const r1 = totalR * pos;
        const r2 = totalR * (1 - pos);
        stampG(nodes.p1, nodes.wiper, 1 / r1);
        stampG(nodes.wiper, nodes.p2, 1 / r2);
      } else if (c.type === 'spst_switch') {
        const g = c.props.closed ? 1e6 : 1e-12; // 1 µΩ closed, 1 TΩ open
        stampG(nodes.p1, nodes.p2, g);
      } else if (c.type === 'spdt_switch') {
        const posA = (c.props.position || 'A') === 'A';
        stampG(nodes.com, nodes.a, posA ? 1e6 : 1e-12);
        stampG(nodes.com, nodes.b, posA ? 1e-12 : 1e6);
      } else if (c.type === 'capacitor') {
        if (isTransient) {
          const cap = c.props.capacitance ?? 1e-5;
          const gc = cap / dt;
          const vPrev = prevState?.get(c.id)?.v ?? 0;
          stampG(nodes.p1, nodes.p2, gc);
          // Companion current source from p2 to p1 (enters p1)
          stampI(nodes.p2, nodes.p1, gc * vPrev);
        } else {
          // DC steady-state: open circuit (GMIN bleed only)
          stampG(nodes.p1, nodes.p2, 1e-12);
        }
      } else if (c.type === 'inductor') {
        if (isTransient) {
          const ind = c.props.inductance ?? 1e-3;
          const gl = dt / ind;
          const iPrev = prevState?.get(c.id)?.i ?? 0;
          stampG(nodes.p1, nodes.p2, gl);
          // Companion current source from p1 to p2
          stampI(nodes.p1, nodes.p2, iPrev);
        } else {
          // DC steady-state: short circuit (1 µΩ)
          stampG(nodes.p1, nodes.p2, 1e6);
        }
      } else if (c.type === 'dc_current') {
        const iVal = c.props.current ?? 0;
        // Flows internally from neg to pos
        stampI(nodes.neg, nodes.pos, iVal);
      } else if (c.type === 'vccs') {
        const gm = c.props.transconductance ?? 0;
        const op = nodes.outPos;
        const on = nodes.outNeg;
        const cp = nodes.ctrlPos;
        const cn = nodes.ctrlNeg;
        // Current leaves outPos? Wait: Iout flows into outPos or out of outPos?
        // Standard VCCS: Iout = gm * (Vcp - Vcn) flows from outPos to outNeg externally,
        // meaning it leaves outPos (+gm*(Vcp-Vcn) in KCL at outPos) and enters outNeg (-gm*(Vcp-Vcn) in KCL at outNeg).
        if (op !== 0 && nodeToIdx.has(op)) {
          const r = nodeToIdx.get(op);
          if (cp !== 0 && nodeToIdx.has(cp)) A[r][nodeToIdx.get(cp)] += gm;
          if (cn !== 0 && nodeToIdx.has(cn)) A[r][nodeToIdx.get(cn)] -= gm;
        }
        if (on !== 0 && nodeToIdx.has(on)) {
          const r = nodeToIdx.get(on);
          if (cp !== 0 && nodeToIdx.has(cp)) A[r][nodeToIdx.get(cp)] -= gm;
          if (cn !== 0 && nodeToIdx.has(cn)) A[r][nodeToIdx.get(cn)] += gm;
        }
      } else if (c.type === 'diode' || c.type === 'led') {
        const vd = vdEstimates.get(c.id) ?? 0.6;
        const isat = c.props.is ?? (c.type === 'led' ? 1e-18 : 1e-12);
        const n = c.props.n ?? (c.type === 'led' ? 2.2 : 1.5);
        const nVt = n * VT;
        const clampedVd = Math.min(vd, nVt * 40);
        const expVal = Math.exp(clampedVd / nVt);
        const id = isat * (expVal - 1) + GMIN * clampedVd;
        const geq = (isat / nVt) * expVal + GMIN;
        const ieq = id - geq * clampedVd;
        stampG(nodes.anode, nodes.cathode, geq);
        stampI(nodes.anode, nodes.cathode, ieq);
      }
    }

    // Stamp voltage sources & VCVS
    vSourceComps.forEach((vs, vIdx) => {
      const row = numNodes + vIdx;
      const nodes = netlist.componentNodes.get(vs.id);

      if (vs.type === 'vcvs') {
        const op = nodes.outPos;
        const on = nodes.outNeg;
        const cp = nodes.ctrlPos;
        const cn = nodes.ctrlNeg;
        const gain = vs.props.gain ?? 1;

        if (op !== 0 && nodeToIdx.has(op)) {
          const idx = nodeToIdx.get(op);
          A[idx][row] += 1;
          A[row][idx] += 1;
        }
        if (on !== 0 && nodeToIdx.has(on)) {
          const idx = nodeToIdx.get(on);
          A[idx][row] -= 1;
          A[row][idx] -= 1;
        }
        if (cp !== 0 && nodeToIdx.has(cp)) {
          A[row][nodeToIdx.get(cp)] -= gain;
        }
        if (cn !== 0 && nodeToIdx.has(cn)) {
          A[row][nodeToIdx.get(cn)] += gain;
        }
        b[row] = 0;
      } else {
        const nPos = nodes.pos;
        const nNeg = nodes.neg;
        if (nPos !== 0 && nodeToIdx.has(nPos)) {
          const idx = nodeToIdx.get(nPos);
          A[idx][row] += 1;
          A[row][idx] += 1;
        }
        if (nNeg !== 0 && nodeToIdx.has(nNeg)) {
          const idx = nodeToIdx.get(nNeg);
          A[idx][row] -= 1;
          A[row][idx] -= 1;
        }
        b[row] = getSourceVoltageAtTime(vs, time, isTransient);
      }
    });

    const sol = solveLinearSystem(A, b);
    return { sol, A, b };
  };

  // Solve (with Newton-Raphson loop if nonlinear components exist)
  const vdEstimates = new Map();
  for (const nl of nonlinearComps) {
    vdEstimates.set(nl.id, nl.type === 'led' ? 1.8 : 0.65);
  }

  let finalResult = null;
  const maxIter = nonlinearComps.length > 0 ? 60 : 1;

  for (let iter = 0; iter < maxIter; iter++) {
    const res = buildAndSolve(vdEstimates);
    if (!res.sol.ok) {
      diagnostics.push({
        severity: 'error',
        code: 'SINGULAR_MATRIX',
        title: 'Singular MNA Matrix',
        message: `The Modified Nodal Analysis matrix is singular (pivot near zero at ${unknownLabels[res.sol.row] || 'row ' + res.sol.row}).`,
        fix: 'Check for floating subcircuits, voltage source loops, or current sources in series with open circuits.'
      });
      return {
        valid: false,
        diagnostics,
        netlist,
        nodeVoltages: new Map(),
        measurements: new Map(),
        wireCurrents: new Map(),
        mnaMatrix: { A: res.A, b: res.b, x: [], unknownLabels }
      };
    }

    finalResult = res;
    if (nonlinearComps.length === 0) break;

    let maxDelta = 0;
    for (const nl of nonlinearComps) {
      const nodes = netlist.componentNodes.get(nl.id);
      const va = nodes.anode === 0 ? 0 : res.sol.x[nodeToIdx.get(nodes.anode)];
      const vk = nodes.cathode === 0 ? 0 : res.sol.x[nodeToIdx.get(nodes.cathode)];
      const vdNew = va - vk;
      const vdOld = vdEstimates.get(nl.id);
      // Damped step to prevent exponential overflow
      const step = Math.max(-0.25, Math.min(0.25, vdNew - vdOld));
      const vdNext = vdOld + step;
      maxDelta = Math.max(maxDelta, Math.abs(vdNew - vdOld));
      vdEstimates.set(nl.id, vdNext);
    }

    if (maxDelta < 1e-6) break;
  }

  const x = finalResult.sol.x;
  const nodeVoltages = new Map([[0, 0]]);
  nonGroundNodes.forEach((nid, idx) => {
    nodeVoltages.set(nid, x[idx]);
  });

  // Compute detailed per-component measurements
  const measurements = new Map();
  // Also track pin currents entering/leaving each (x, y) point for wire current calculation
  // Convention: positive = current leaving component pin into the wire node
  const pinOutCurrents = new Map(); // "x,y" -> sum of currents entering the wire network from component pins
  const addPinOutCurrent = (xCoord, yCoord, currentIntoWire) => {
    const k = `${xCoord},${yCoord}`;
    pinOutCurrents.set(k, (pinOutCurrents.get(k) || 0) + currentIntoWire);
  };

  vSourceComps.forEach((vs, vIdx) => {
    const iBranch = x[numNodes + vIdx]; // Passive sign: enters pos, leaves neg
    const nodes = netlist.componentNodes.get(vs.id);
    const pins = getComponentPins(vs);

    if (vs.type === 'vcvs') {
      const vOut1 = nodeVoltages.get(nodes.outPos) ?? 0;
      const vOut2 = nodeVoltages.get(nodes.outNeg) ?? 0;
      const vDrop = vOut1 - vOut2;
      const power = vDrop * iBranch;
      measurements.set(vs.id, {
        type: vs.type,
        label: vs.label,
        V1: vOut1,
        V2: vOut2,
        V: vDrop,
        I: iBranch,
        P: power,
        absorbed: power >= 0,
        direction: iBranch >= 0 ? 'Out+ → Out-' : 'Out- → Out+'
      });
      const pOutPos = pins.find((p) => p.id === 'outPos');
      const pOutNeg = pins.find((p) => p.id === 'outNeg');
      if (pOutPos) addPinOutCurrent(pOutPos.x, pOutPos.y, -iBranch);
      if (pOutNeg) addPinOutCurrent(pOutNeg.x, pOutNeg.y, iBranch);
    } else {
      const v1 = nodeVoltages.get(nodes.pos) ?? 0;
      const v2 = nodeVoltages.get(nodes.neg) ?? 0;
      const vDrop = v1 - v2;
      const power = vDrop * iBranch;
      measurements.set(vs.id, {
        type: vs.type,
        label: vs.label,
        V1: v1,
        V2: v2,
        V: vDrop,
        I: iBranch,
        P: power,
        absorbed: power >= 0,
        direction: iBranch >= 0 ? '+ → -' : '- → +'
      });
      const pPos = pins.find((p) => p.id === 'pos');
      const pNeg = pins.find((p) => p.id === 'neg');
      if (pPos) addPinOutCurrent(pPos.x, pPos.y, -iBranch);
      if (pNeg) addPinOutCurrent(pNeg.x, pNeg.y, iBranch);
    }
  });

  for (const c of circuit.components) {
    if (measurements.has(c.id)) continue;
    const nodes = netlist.componentNodes.get(c.id);
    const pins = getComponentPins(c);

    if (c.type === 'resistor') {
      const v1 = nodeVoltages.get(nodes.p1) ?? 0;
      const v2 = nodeVoltages.get(nodes.p2) ?? 0;
      const vDrop = v1 - v2;
      const R = c.props.resistance;
      const I = vDrop / R;
      const P = vDrop * I;
      measurements.set(c.id, {
        type: 'resistor',
        label: c.label,
        R,
        V1: v1,
        V2: v2,
        V: vDrop,
        I,
        P,
        absorbed: true,
        direction: Math.abs(I) < 1e-12 ? '0 A' : I > 0 ? '1 → 2' : '2 → 1',
        polarity: Math.abs(vDrop) < 1e-12 ? '0 V' : vDrop > 0 ? '+1 / -2' : '-1 / +2'
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -I);
      addPinOutCurrent(pins[1].x, pins[1].y, I);
    } else if (c.type === 'spdt_switch') {
      const vCom = nodeVoltages.get(nodes.com) ?? 0;
      const vA = nodeVoltages.get(nodes.a) ?? 0;
      const vB = nodeVoltages.get(nodes.b) ?? 0;
      const posA = (c.props.position || 'A') === 'A';
      const iA = (vCom - vA) * (posA ? 1e6 : 1e-12);
      const iB = (vCom - vB) * (posA ? 1e-12 : 1e6);
      const iCom = iA + iB;
      const vDrop = posA ? vCom - vA : vCom - vB;
      measurements.set(c.id, {
        type: 'spdt_switch',
        label: c.label,
        V1: vCom,
        V2: posA ? vA : vB,
        V: vDrop,
        I: iCom,
        P: vDrop * iCom,
        absorbed: true
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -iCom);
      addPinOutCurrent(pins[1].x, pins[1].y, iA);
      addPinOutCurrent(pins[2].x, pins[2].y, iB);
    } else if (c.type === 'potentiometer') {
      const v1 = nodeVoltages.get(nodes.p1) ?? 0;
      const v2 = nodeVoltages.get(nodes.p2) ?? 0;
      const vw = nodeVoltages.get(nodes.wiper) ?? 0;
      const totalR = c.props.resistance;
      const pos = Math.min(0.999, Math.max(0.001, c.props.position ?? 0.5));
      const r1 = totalR * pos;
      const r2 = totalR * (1 - pos);
      const i1 = (v1 - vw) / r1;
      const i2 = (vw - v2) / r2;
      const iw = i2 - i1;
      const p = (v1 - vw) * i1 + (vw - v2) * i2;
      measurements.set(c.id, {
        type: 'potentiometer',
        label: c.label,
        R: totalR,
        V1: v1,
        V2: v2,
        Vw: vw,
        V: v1 - v2,
        I: i1,
        I2: i2,
        Iw: iw,
        P: p,
        absorbed: true
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -i1);
      addPinOutCurrent(pins[1].x, pins[1].y, i2);
      addPinOutCurrent(pins[2].x, pins[2].y, -iw);
    } else if (c.type === 'spst_switch') {
      const v1 = nodeVoltages.get(nodes.p1) ?? 0;
      const v2 = nodeVoltages.get(nodes.p2) ?? 0;
      const vDrop = v1 - v2;
      const R = c.props.closed ? 1e-6 : 1e12;
      const I = vDrop / R;
      measurements.set(c.id, {
        type: 'spst_switch',
        label: c.label,
        V1: v1,
        V2: v2,
        V: vDrop,
        I,
        P: vDrop * I,
        absorbed: true
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -I);
      addPinOutCurrent(pins[1].x, pins[1].y, I);
    } else if (c.type === 'spdt_switch') {
      const vCom = nodeVoltages.get(nodes.com) ?? 0;
      const vA = nodeVoltages.get(nodes.a) ?? 0;
      const vB = nodeVoltages.get(nodes.b) ?? 0;
      const posA = (c.props.position || 'A') === 'A';
      const iA = (vCom - vA) * (posA ? 1e6 : 1e-12);
      const iB = (vCom - vB) * (posA ? 1e-12 : 1e6);
      const iCom = iA + iB;
      const vDrop = posA ? vCom - vA : vCom - vB;
      measurements.set(c.id, {
        type: 'spdt_switch',
        label: c.label,
        V1: vCom,
        V2: posA ? vA : vB,
        V: vDrop,
        I: iCom,
        P: vDrop * iCom,
        absorbed: true
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -iCom);
      addPinOutCurrent(pins[1].x, pins[1].y, iA);
      addPinOutCurrent(pins[2].x, pins[2].y, iB);
    } else if (c.type === 'dc_current') {
      const v1 = nodeVoltages.get(nodes.pos) ?? 0;
      const v2 = nodeVoltages.get(nodes.neg) ?? 0;
      const vDrop = v1 - v2;
      const iSrc = c.props.current ?? 0;
      // Passive sign: current entering pos is -iSrc
      const iPassive = -iSrc;
      const P = vDrop * iPassive;
      measurements.set(c.id, {
        type: 'dc_current',
        label: c.label,
        V1: v1,
        V2: v2,
        V: vDrop,
        I: iSrc,
        P,
        absorbed: P >= 0,
        direction: iSrc >= 0 ? '- → +' : '+ → -'
      });
      const pPos = pins.find((p) => p.id === 'pos');
      const pNeg = pins.find((p) => p.id === 'neg');
      if (pPos) addPinOutCurrent(pPos.x, pPos.y, iSrc);
      if (pNeg) addPinOutCurrent(pNeg.x, pNeg.y, -iSrc);
    } else if (c.type === 'capacitor') {
      const v1 = nodeVoltages.get(nodes.p1) ?? 0;
      const v2 = nodeVoltages.get(nodes.p2) ?? 0;
      const vDrop = v1 - v2;
      let I = 0;
      if (isTransient) {
        const cap = c.props.capacitance ?? 1e-5;
        const vPrev = prevState?.get(c.id)?.v ?? 0;
        I = (cap / dt) * (vDrop - vPrev);
      }
      measurements.set(c.id, {
        type: 'capacitor',
        label: c.label,
        V1: v1,
        V2: v2,
        V: vDrop,
        I,
        P: vDrop * I,
        absorbed: vDrop * I >= 0
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -I);
      addPinOutCurrent(pins[1].x, pins[1].y, I);
    } else if (c.type === 'spdt_switch') {
      const vCom = nodeVoltages.get(nodes.com) ?? 0;
      const vA = nodeVoltages.get(nodes.a) ?? 0;
      const vB = nodeVoltages.get(nodes.b) ?? 0;
      const posA = (c.props.position || 'A') === 'A';
      const iA = (vCom - vA) * (posA ? 1e6 : 1e-12);
      const iB = (vCom - vB) * (posA ? 1e-12 : 1e6);
      const iCom = iA + iB;
      const vDrop = posA ? vCom - vA : vCom - vB;
      measurements.set(c.id, {
        type: 'spdt_switch',
        label: c.label,
        V1: vCom,
        V2: posA ? vA : vB,
        V: vDrop,
        I: iCom,
        P: vDrop * iCom,
        absorbed: true
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -iCom);
      addPinOutCurrent(pins[1].x, pins[1].y, iA);
      addPinOutCurrent(pins[2].x, pins[2].y, iB);
    } else if (c.type === 'inductor') {
      const v1 = nodeVoltages.get(nodes.p1) ?? 0;
      const v2 = nodeVoltages.get(nodes.p2) ?? 0;
      const vDrop = v1 - v2;
      let I = 0;
      if (isTransient) {
        const ind = c.props.inductance ?? 1e-3;
        const iPrev = prevState?.get(c.id)?.i ?? 0;
        I = iPrev + (dt / ind) * vDrop;
      } else {
        I = vDrop / 1e-6;
      }
      measurements.set(c.id, {
        type: 'inductor',
        label: c.label,
        V1: v1,
        V2: v2,
        V: vDrop,
        I,
        P: vDrop * I,
        absorbed: vDrop * I >= 0
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -I);
      addPinOutCurrent(pins[1].x, pins[1].y, I);
    } else if (c.type === 'spdt_switch') {
      const vCom = nodeVoltages.get(nodes.com) ?? 0;
      const vA = nodeVoltages.get(nodes.a) ?? 0;
      const vB = nodeVoltages.get(nodes.b) ?? 0;
      const posA = (c.props.position || 'A') === 'A';
      const iA = (vCom - vA) * (posA ? 1e6 : 1e-12);
      const iB = (vCom - vB) * (posA ? 1e-12 : 1e6);
      const iCom = iA + iB;
      const vDrop = posA ? vCom - vA : vCom - vB;
      measurements.set(c.id, {
        type: 'spdt_switch',
        label: c.label,
        V1: vCom,
        V2: posA ? vA : vB,
        V: vDrop,
        I: iCom,
        P: vDrop * iCom,
        absorbed: true
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -iCom);
      addPinOutCurrent(pins[1].x, pins[1].y, iA);
      addPinOutCurrent(pins[2].x, pins[2].y, iB);
    } else if (c.type === 'diode' || c.type === 'led') {
      const v1 = nodeVoltages.get(nodes.anode) ?? 0;
      const v2 = nodeVoltages.get(nodes.cathode) ?? 0;
      const vd = v1 - v2;
      const isat = c.props.is ?? (c.type === 'led' ? 1e-18 : 1e-12);
      const n = c.props.n ?? (c.type === 'led' ? 2.2 : 1.5);
      const nVt = n * VT;
      const I = isat * (Math.exp(Math.min(vd, nVt * 40) / nVt) - 1) + GMIN * vd;
      measurements.set(c.id, {
        type: c.type,
        label: c.label,
        V1: v1,
        V2: v2,
        V: vd,
        I,
        P: vd * I,
        absorbed: true,
        conducting: I > 1e-5
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -I);
      addPinOutCurrent(pins[1].x, pins[1].y, I);
    } else if (c.type === 'spdt_switch') {
      const vCom = nodeVoltages.get(nodes.com) ?? 0;
      const vA = nodeVoltages.get(nodes.a) ?? 0;
      const vB = nodeVoltages.get(nodes.b) ?? 0;
      const posA = (c.props.position || 'A') === 'A';
      const iA = (vCom - vA) * (posA ? 1e6 : 1e-12);
      const iB = (vCom - vB) * (posA ? 1e-12 : 1e6);
      const iCom = iA + iB;
      const vDrop = posA ? vCom - vA : vCom - vB;
      measurements.set(c.id, {
        type: 'spdt_switch',
        label: c.label,
        V1: vCom,
        V2: posA ? vA : vB,
        V: vDrop,
        I: iCom,
        P: vDrop * iCom,
        absorbed: true
      });
      addPinOutCurrent(pins[0].x, pins[0].y, -iCom);
      addPinOutCurrent(pins[1].x, pins[1].y, iA);
      addPinOutCurrent(pins[2].x, pins[2].y, iB);
    } else if (c.type === 'vccs') {
      const vop = nodeVoltages.get(nodes.outPos) ?? 0;
      const von = nodeVoltages.get(nodes.outNeg) ?? 0;
      const vcp = nodeVoltages.get(nodes.ctrlPos) ?? 0;
      const vcn = nodeVoltages.get(nodes.ctrlNeg) ?? 0;
      const gm = c.props.transconductance ?? 0;
      const I = gm * (vcp - vcn);
      const vDrop = vop - von;
      measurements.set(c.id, {
        type: 'vccs',
        label: c.label,
        V1: vop,
        V2: von,
        V: vDrop,
        I,
        P: vDrop * I,
        absorbed: vDrop * I >= 0
      });
      const pOutPos = pins.find((p) => p.id === 'outPos');
      const pOutNeg = pins.find((p) => p.id === 'outNeg');
      if (pOutPos) addPinOutCurrent(pOutPos.x, pOutPos.y, -I);
      if (pOutNeg) addPinOutCurrent(pOutNeg.x, pOutNeg.y, I);
    }
  }

  // Calculate exact wire currents via spanning-tree KCL per node
  const wireCurrents = computeWireCurrents(circuit.wires, pinOutCurrents);

  return {
    valid: true,
    diagnostics,
    netlist,
    nodeVoltages,
    measurements,
    wireCurrents,
    mnaMatrix: {
      A: finalResult.A,
      b: finalResult.b,
      x,
      unknownLabels
    }
  };
}

/**
 * Compute current flowing through each wire segment using tree KCL from pin injections.
 */
function computeWireCurrents(wires, pinOutCurrents) {
  const wireCurrents = new Map();
  if (wires.length === 0) return wireCurrents;

  const adj = new Map();
  const addAdj = (k, wire, otherK) => {
    if (!adj.has(k)) adj.set(k, []);
    adj.get(k).push({ wire, otherK });
  };

  for (const w of wires) {
    const k1 = `${w.x1},${w.y1}`;
    const k2 = `${w.x2},${w.y2}`;
    addAdj(k1, w, k2);
    addAdj(k2, w, k1);
    wireCurrents.set(w.id, { current: 0, fromX: w.x1, fromY: w.y1, toX: w.x2, toY: w.y2 });
  }

  const visited = new Set();
  const dfs = (u, parentWire, parentKey) => {
    visited.add(u);
    let netCurrent = pinOutCurrents.get(u) || 0;
    const neighbors = adj.get(u) || [];
    for (const { wire, otherK } of neighbors) {
      if (visited.has(otherK)) continue;
      const childFlow = dfs(otherK, wire, u);
      netCurrent += childFlow;
    }
    if (parentWire) {
      // netCurrent flows from u -> parentKey
      const [ux, uy] = u.split(',').map(Number);
      const [px, py] = parentKey.split(',').map(Number);
      wireCurrents.set(parentWire.id, {
        current: netCurrent,
        fromX: ux,
        fromY: uy,
        toX: px,
        toY: py
      });
    }
    return netCurrent;
  };

  for (const k of adj.keys()) {
    if (!visited.has(k)) {
      dfs(k, null, null);
    }
  }

  return wireCurrents;
}
