import { Circuit } from '../core/circuit.js';
import { solveCircuit } from '../solver/mna.js';
import { PRESET_CIRCUITS } from '../storage/presets.js';
import { analyzePower } from '../analysis/power.js';
import { analyzeNodeKCL } from '../analysis/fundamental.js';
import { analyzeTheveninNorton } from '../analysis/theveninNorton.js';

function approxEqual(a, b, tol = 1e-6) {
  return Math.abs(a - b) <= tol;
}

export function runAllValidationTests() {
  const results = [];
  const assert = (name, cond, detail = '') => {
    results.push({ name, pass: Boolean(cond), detail });
  };

  // --- Mandatory Test 1: Single Resistor ---
  {
    const c = new Circuit(structuredClone(PRESET_CIRCUITS[0]));
    const sol = solveCircuit(c);
    const r1 = sol.measurements.get('r1');
    assert('Test 1: Solved validly', sol.valid);
    assert('Test 1: R1 Current = 2 A', approxEqual(Math.abs(r1?.I), 2), `Got ${r1?.I}`);
    assert('Test 1: R1 Voltage = 12 V', approxEqual(Math.abs(r1?.V), 12), `Got ${r1?.V}`);
    assert('Test 1: R1 Power = 24 W', approxEqual(r1?.P, 24), `Got ${r1?.P}`);
  }

  // --- Mandatory Test 2: Series Circuit ---
  {
    const c = new Circuit(structuredClone(PRESET_CIRCUITS[1]));
    const sol = solveCircuit(c);
    const r1 = sol.measurements.get('r1');
    const r2 = sol.measurements.get('r2');
    const v1 = sol.measurements.get('v1');
    assert('Test 2: Solved validly', sol.valid);
    assert('Test 2: Total Current = 2 A', approxEqual(Math.abs(v1?.I), 2), `Got ${v1?.I}`);
    assert('Test 2: R1 Voltage = 4 V', approxEqual(Math.abs(r1?.V), 4), `Got ${r1?.V}`);
    assert('Test 2: R2 Voltage = 8 V', approxEqual(Math.abs(r2?.V), 8), `Got ${r2?.V}`);
    assert('Test 2: R1 Power = 8 W', approxEqual(r1?.P, 8), `Got ${r1?.P}`);
    assert('Test 2: R2 Power = 16 W', approxEqual(r2?.P, 16), `Got ${r2?.P}`);
  }

  // --- Mandatory Test 3: Parallel Circuit ---
  {
    const c = new Circuit(structuredClone(PRESET_CIRCUITS[2]));
    const sol = solveCircuit(c);
    const r1 = sol.measurements.get('r1');
    const r2 = sol.measurements.get('r2');
    const v1 = sol.measurements.get('v1');
    assert('Test 3: Solved validly', sol.valid);
    assert('Test 3: R1 Current = 2 A', approxEqual(Math.abs(r1?.I), 2), `Got ${r1?.I}`);
    assert('Test 3: R2 Current = 4 A', approxEqual(Math.abs(r2?.I), 4), `Got ${r2?.I}`);
    assert('Test 3: Total Current = 6 A', approxEqual(Math.abs(v1?.I), 6), `Got ${v1?.I}`);
    assert('Test 3: R1 Power = 24 W', approxEqual(r1?.P, 24), `Got ${r1?.P}`);
    assert('Test 3: R2 Power = 48 W', approxEqual(r2?.P, 48), `Got ${r2?.P}`);
  }

  // --- Mandatory Test 4: Mixed Circuit ---
  {
    const c = new Circuit(structuredClone(PRESET_CIRCUITS[3]));
    const sol = solveCircuit(c);
    const r1 = sol.measurements.get('r1');
    const r2 = sol.measurements.get('r2');
    const r3 = sol.measurements.get('r3');
    const v1 = sol.measurements.get('v1');
    assert('Test 4: Solved validly', sol.valid);
    assert('Test 4: Total Current = 3 A', approxEqual(Math.abs(v1?.I), 3), `Got ${v1?.I}`);
    assert('Test 4: R1 Voltage = 6 V', approxEqual(Math.abs(r1?.V), 6), `Got ${r1?.V}`);
    assert('Test 4: R2 Voltage = 6 V', approxEqual(Math.abs(r2?.V), 6), `Got ${r2?.V}`);
    assert('Test 4: R3 Voltage = 6 V', approxEqual(Math.abs(r3?.V), 6), `Got ${r3?.V}`);
    assert('Test 4: R2 Current = 1 A', approxEqual(Math.abs(r2?.I), 1), `Got ${r2?.I}`);
    assert('Test 4: R3 Current = 2 A', approxEqual(Math.abs(r3?.I), 2), `Got ${r3?.I}`);
  }

  // --- Crossing Wires Without Junction ---
  {
    const c = new Circuit({ name: 'CrossCheck', components: [], wires: [] });
    c.addWire(-40, 0, 40, 0, false);
    c.addWire(0, -40, 0, 40, false);
    const net = c.extractNetlist();
    assert('Crossing wires without junction remain 2 distinct nodes', net.nodes.size === 2, `Nodes: ${net.nodes.size}`);
  }

  // --- Power Conservation & KCL on Dual-Source Network ---
  {
    const c = new Circuit(structuredClone(PRESET_CIRCUITS[4]));
    const sol = solveCircuit(c);
    const pwr = analyzePower(c, sol);
    assert('Power Conservation ΣP = 0 on Dual-Source', pwr.balanced, `Net sum: ${pwr.netSum}`);

    let allKclPass = true;
    for (const nid of sol.netlist.nodes.keys()) {
      if (nid === 0) continue;
      const kcl = analyzeNodeKCL(c, sol, nid);
      if (kcl && !kcl.kclSatisfied) allKclPass = false;
    }
    assert('KCL satisfied at all non-ground nodes', allKclPass);

    // Thevenin / Norton check across middle node and GND
    const r2Nodes = sol.netlist.componentNodes.get('r2');
    const th = analyzeTheveninNorton(c, sol, r2Nodes.p1, 0);
    assert(
      'Thevenin Vth = In * Rth',
      th.valid && th.Rth !== null && th.In !== null && approxEqual(th.Vth, th.In * th.Rth, 1e-4),
      `Vth=${th.Vth}, In=${th.In}, Rth=${th.Rth}`
    );
  }

  // --- Diagnostics Checks ---
  {
    const cNoGnd = new Circuit({
      name: 'NoGnd',
      components: [
        { id: 'v1', type: 'dc_voltage', label: 'V1', x: 0, y: 0, rotation: 0, props: { voltage: 5 } },
        { id: 'r1', type: 'resistor', label: 'R1', x: 80, y: 0, rotation: 90, props: { resistance: 100 } }
      ],
      wires: [
        { id: 'w1', x1: 0, y1: -40, x2: 80, y2: -40 },
        { id: 'w2', x1: 0, y1: 40, x2: 80, y2: 40 }
      ]
    });
    const solNoGnd = solveCircuit(cNoGnd);
    assert(
      'Diagnostics: Missing ground detected & not solved',
      !solNoGnd.valid && solNoGnd.diagnostics.some((d) => d.code === 'MISSING_GROUND')
    );

    const cZeroR = new Circuit(structuredClone(PRESET_CIRCUITS[0]));
    cZeroR.components.find((x) => x.id === 'r1').props.resistance = 0;
    const solZeroR = solveCircuit(cZeroR);
    assert(
      'Diagnostics: Zero-ohm resistor detected',
      !solZeroR.valid && solZeroR.diagnostics.some((d) => d.code === 'ZERO_OHM_RESISTOR')
    );
  }

  return results;
}
