import { Circuit } from '../core/circuit.js';
import { solveCircuit } from '../solver/mna.js';
import { PRESET_CIRCUITS } from '../storage/presets.js';
import { analyzePower } from '../analysis/power.js';
import { analyzeNodeKCL, findFundamentalLoops } from '../analysis/fundamental.js';
import { analyzeTheveninNorton } from '../analysis/theveninNorton.js';
import { getComponentPins } from '../core/components.js';
import { EditorInteraction } from '../editor/interaction.js';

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

  // --- Phase 2: Connectivity & Automatic Node Detection Tests (1-8) ---
  {
    // P2 TEST 1: Single resistor connected to a voltage source (2 nodes: GND + N1)
    const c1 = new Circuit(structuredClone(PRESET_CIRCUITS[0]));
    const n1 = c1.extractNetlist();
    assert('Phase 2 Test 1: Single resistor has 2 nodes (GND + N1)', n1.nodes.size === 2 && n1.hasGround, `Nodes: ${n1.nodes.size}`);
    assert('Phase 2 Test 1: Terminal records populated', n1.terminals.has('r1:p1') && n1.terminals.get('r1:p1').connectedWireIds.length > 0);

    // P2 TEST 2: Two resistors in series (3 nodes: GND, N1, N2)
    const c2 = new Circuit(structuredClone(PRESET_CIRCUITS[1]));
    const n2 = c2.extractNetlist();
    assert('Phase 2 Test 2: Series circuit has 3 nodes', n2.nodes.size === 3, `Nodes: ${n2.nodes.size}`);

    // P2 TEST 3: Two resistors in parallel (2 nodes: GND + N1)
    const c3 = new Circuit(structuredClone(PRESET_CIRCUITS[2]));
    const n3 = c3.extractNetlist();
    assert('Phase 2 Test 3: Parallel circuit has 2 nodes', n3.nodes.size === 2, `Nodes: ${n3.nodes.size}`);

    // P2 TEST 4: Mixed series-parallel circuit (3 nodes: GND, N1, N2)
    const c4 = new Circuit(structuredClone(PRESET_CIRCUITS[3]));
    const n4 = c4.extractNetlist();
    assert('Phase 2 Test 4: Mixed circuit has 3 nodes', n4.nodes.size === 3, `Nodes: ${n4.nodes.size}`);

    // P2 TEST 5: Two separate electrical networks
    const c5 = new Circuit({
      name: 'TwoNetworks',
      components: [
        { id: 'v1', type: 'dc_voltage', label: 'V1', x: -100, y: 0, rotation: 0, props: { voltage: 5 } },
        { id: 'r1', type: 'resistor', label: 'R1', x: -20, y: 0, rotation: 90, props: { resistance: 100 } },
        { id: 'g1', type: 'ground', label: 'GND1', x: -100, y: 80, rotation: 0, props: {} },
        { id: 'v2', type: 'dc_voltage', label: 'V2', x: 100, y: 0, rotation: 0, props: { voltage: 9 } },
        { id: 'r2', type: 'resistor', label: 'R2', x: 180, y: 0, rotation: 90, props: { resistance: 200 } }
      ],
      wires: [
        { id: 'w1', x1: -100, y1: -40, x2: -20, y2: -40 },
        { id: 'w2', x1: -20, y1: 40, x2: -100, y2: 40 },
        { id: 'w3', x1: -100, y1: 40, x2: -100, y2: 60 },
        { id: 'w4', x1: 100, y1: -40, x2: 180, y2: -40 },
        { id: 'w5', x1: 180, y1: 40, x2: 100, y2: 40 }
      ]
    });
    const sol5 = solveCircuit(c5);
    assert(
      'Phase 2 Test 5: Two separate networks detected',
      sol5.netlist.networks.length === 2 && sol5.diagnostics.some((d) => d.code === 'DISCONNECTED_NETWORKS'),
      `Networks: ${sol5.netlist.networks.length}`
    );

    // P2 TEST 6: Circuit with a floating node
    assert(
      'Phase 2 Test 6: Floating node detected',
      sol5.diagnostics.some((d) => d.code === 'FLOATING_NODE')
    );

    // P2 TEST 7: Circuit with an unconnected terminal
    const c7 = new Circuit({
      name: 'UnconnectedTerminal',
      components: [
        { id: 'v1', type: 'dc_voltage', label: 'V1', x: 0, y: 0, rotation: 0, props: { voltage: 5 } },
        { id: 'r1', type: 'resistor', label: 'R1', x: 80, y: 0, rotation: 90, props: { resistance: 100 } },
        { id: 'g1', type: 'ground', label: 'GND', x: 0, y: 80, rotation: 0, props: {} }
      ],
      wires: [
        { id: 'w1', x1: 0, y1: -40, x2: 80, y2: -40 },
        { id: 'w2', x1: 0, y1: 40, x2: 0, y2: 60 }
      ]
    });
    const sol7 = solveCircuit(c7);
    assert(
      'Phase 2 Test 7: Unconnected terminal detected',
      sol7.netlist.unconnectedPins.some((p) => p.compId === 'r1' && p.pinId === 'p2') &&
      sol7.diagnostics.some((d) => d.code === 'UNCONNECTED_TERMINAL')
    );

    // P2 TEST 8: Circuit with multiple ground symbols share node 0
    const c8 = new Circuit({
      name: 'MultiGround',
      components: [
        { id: 'v1', type: 'dc_voltage', label: 'V1', x: -80, y: 0, rotation: 0, props: { voltage: 10 } },
        { id: 'r1', type: 'resistor', label: 'R1', x: 80, y: 0, rotation: 90, props: { resistance: 5 } },
        { id: 'g1', type: 'ground', label: 'GND1', x: -80, y: 80, rotation: 0, props: {} },
        { id: 'g2', type: 'ground', label: 'GND2', x: 80, y: 80, rotation: 0, props: {} }
      ],
      wires: [
        { id: 'w1', x1: -80, y1: -40, x2: 80, y2: -40 },
        { id: 'w2', x1: -80, y1: 40, x2: -80, y2: 60 },
        { id: 'w3', x1: 80, y1: 40, x2: 80, y2: 60 }
      ]
    });
    const sol8 = solveCircuit(c8);
    const n8 = sol8.netlist;
    assert(
      'Phase 2 Test 8: Multiple ground symbols share node 0 & solve V1/R1 = 2 A',
      n8.componentNodes.get('v1').neg === 0 &&
      n8.componentNodes.get('r1').p2 === 0 &&
      sol8.valid &&
      approxEqual(Math.abs(sol8.measurements.get('r1').I), 2),
      `R1 I=${sol8.measurements.get('r1')?.I}`
    );
  }

  // --- Phase 2 Builder: Move, Rotate, Duplicate, Undo/Redo, Save/Reload ---
  {
    const c = new Circuit({ name: 'BuilderTest', components: [], wires: [] });
    const v1 = c.addComponent('dc_voltage', -80, 0, 0, { voltage: 12 });
    const r1 = c.addComponent('resistor', 80, 0, 90, { resistance: 6 });
    const r2 = c.addComponent('resistor', 160, 0, 90, { resistance: 6 });
    const g1 = c.addComponent('ground', -80, 80, 0);
    c.addWire(-80, -40, 80, -40);
    c.addWire(80, -40, 160, -40);
    c.addWire(80, 40, -80, 40);
    c.addWire(160, 40, 80, 40);
    c.addWire(-80, 40, -80, 60);

    // Move connected resistor R2 and verify circuit still solves with R2 connected
    c.moveComponent(r2.id, 200, 20, true);
    const solMove = solveCircuit(c);
    assert(
      'Builder: Move connected resistor preserves connectivity',
      solMove.valid && approxEqual(Math.abs(solMove.measurements.get(r2.id).I), 2),
      `R2 I=${solMove.measurements.get(r2.id)?.I}`
    );

    // Rotate connected resistor R2 and verify connection preserved
    c.rotateComponent(r2.id, true);
    const solRot = solveCircuit(c);
    assert(
      'Builder: Rotate connected resistor preserves connectivity',
      solRot.valid && approxEqual(Math.abs(solRot.measurements.get(r2.id).I), 2),
      `R2 I=${solRot.measurements.get(r2.id)?.I}`
    );

    // Duplicate component
    const r3 = c.duplicateComponent(r1.id, true);
    assert('Builder: Duplicate component creates distinct ID & label', r3 && r3.id !== r1.id && r3.label !== r1.label);

    // Undo / Redo
    const countBeforeUndo = c.components.length;
    c.undo();
    assert('Builder: Undo reverts duplicate', c.components.length === countBeforeUndo - 1);
    c.redo();
    assert('Builder: Redo restores duplicate', c.components.length === countBeforeUndo);

    // Delete connected component
    c.removeComponent(r3.id, true);
    assert('Builder: Delete component removes it', !c.components.some((x) => x.id === r3.id));

    // Save / Reload JSON round-trip
    const json = JSON.parse(JSON.stringify(c.toJSON()));
    const reloaded = new Circuit(json);
    const solReload = solveCircuit(reloaded);
    assert(
      'Builder: Save & reload JSON preserves circuit & solution',
      solReload.valid && reloaded.components.length === c.components.length && reloaded.wires.length === c.wires.length
    );
  }

  // --- Phase 9 & Phase 10: Empty-State & Comprehensive Accuracy Tests ---
  {
    const empty = new Circuit({ name: 'EmptyProject', components: [], wires: [] });
    const emptySol = solveCircuit(empty);
    assert('Phase 9: Empty circuit has 0 components & 0 wires', empty.components.length === 0 && empty.wires.length === 0);
    assert('Phase 9: Empty circuit does not produce false solved state', !emptySol.valid && emptySol.measurements.size === 0);
    const emptyReloaded = new Circuit(JSON.parse(JSON.stringify(empty.toJSON())));
    assert('Phase 9: Empty project remains empty after save/reload', emptyReloaded.components.length === 0 && emptyReloaded.wires.length === 0);

    // Phase 10: Verify P = V*I = I^2*R = V^2/R, KCL, KVL, and Power Conservation on Tests A-D (Presets 0-3)
    for (let idx = 0; idx < 4; idx++) {
      const c = new Circuit(structuredClone(PRESET_CIRCUITS[idx]));
      const sol = solveCircuit(c);
      const pwr = analyzePower(c, sol);
      let powerEqOk = true;
      for (const comp of c.components) {
        if (comp.type !== 'resistor') continue;
        const m = sol.measurements.get(comp.id);
        const r = comp.props.resistance;
        if (!approxEqual(m.P, m.I * m.I * r, 1e-6) || !approxEqual(m.P, (m.V * m.V) / r, 1e-6)) {
          powerEqOk = false;
        }
      }
      let kclOk = true;
      for (const nid of sol.netlist.nodes.keys()) {
        if (nid === 0) continue;
        const kcl = analyzeNodeKCL(c, sol, nid);
        if (kcl && !kcl.kclSatisfied) kclOk = false;
      }
      const loops = findFundamentalLoops(c, sol.netlist);
      let kvlOk = loops.length > 0;
      for (const loop of loops) {
        let sumV = 0;
        for (const edge of loop) {
          sumV += (sol.nodeVoltages.get(edge.fromNode) ?? 0) - (sol.nodeVoltages.get(edge.toNode) ?? 0);
        }
        if (Math.abs(sumV) > 1e-6) kvlOk = false;
      }
      assert(
        `Phase 10 Test ${String.fromCharCode(65 + idx)}: P=I²R=V²/R, KCL, KVL, ΣP=0`,
        sol.valid && pwr.balanced && powerEqOk && kclOk && kvlOk
      );
    }
  }

  // --- Phase 11: Smart Component Placement & Automatic Wire Insertion ---
  {
    // 1 & 5 & 10. Place resistor in middle of horizontal wire connected to voltage source & another resistor
    const cH = new Circuit({ name: 'HorizInsert', components: [], wires: [] });
    cH.addComponent('dc_voltage', -120, 0, 0, { voltage: 12 }, 'V1', false);
    cH.addComponent('resistor', 120, 0, 90, { resistance: 4 }, 'R1', false);
    cH.addComponent('ground', -120, 80, 0, {}, 'GND', false);
    // Horizontal top wire from (-120, -40) to (120, -40) length 240px
    const topWire = cH.addWire(-120, -40, 120, -40, false);
    cH.addWire(120, 40, -120, 40, false);
    cH.addWire(-120, 40, -120, 60, false);

    const insH = cH.placeComponentSmart('resistor', 0, -40, 0, { resistance: 2 }, 'R2', true);
    const solH = solveCircuit(cH);
    assert(
      'Phase 11 (Horiz): Resistor inserted into horizontal wire & old wire removed',
      insH.ok && insH.insertedOnWire && !cH.wires.some((w) => w.id === topWire.id)
    );
    assert(
      'Phase 11 (Horiz): 12V across 2Ω + 4Ω series solves I = 2 A',
      solH.valid && approxEqual(Math.abs(solH.measurements.get(insH.component.id).I), 2),
      `R2 I=${solH.measurements.get(insH.component.id)?.I}`
    );

    // 8. Undo & Redo automatic wire insertion
    cH.undo();
    assert('Phase 11 (Undo): Restores original continuous wire', cH.wires.some((w) => w.id === topWire.id) && cH.components.length === 3);
    cH.redo();
    assert('Phase 11 (Redo): Re-applies wire split & component', !cH.wires.some((w) => w.id === topWire.id) && cH.components.length === 4);

    // 7. Move automatically connected component & verify circuit stays connected
    cH.moveComponent(insH.component.id, 0, -60, true);
    const solMove = solveCircuit(cH);
    assert('Phase 11 (Move): Moving inserted component preserves 2 A circuit', solMove.valid && approxEqual(Math.abs(solMove.measurements.get(insH.component.id).I), 2));

    // 2 & 3. Place resistor (even unrotated) on vertical wire -> auto-aligns vertically & splits
    const cV = new Circuit({ name: 'VertInsert', components: [], wires: [] });
    cV.addComponent('dc_voltage', -80, 0, 0, { voltage: 10 }, 'V1', false);
    cV.addComponent('ground', -80, 120, 0, {}, 'GND', false);
    cV.addWire(-80, -40, 80, -40, false);
    const vertWire = cV.addWire(80, -40, 80, 80, false); // 120px vertical wire
    cV.addWire(80, 80, -80, 80, false);
    cV.addWire(-80, 40, -80, 80, false);
    cV.addWire(-80, 80, -80, 100, false);

    const insV = cV.placeComponentSmart('resistor', 80, 20, 0, { resistance: 5 }, 'R1', true);
    const solV = solveCircuit(cV);
    assert(
      'Phase 11 (Vert): Auto-aligns rotation=90/270 & splits vertical wire (10V/5Ω = 2 A)',
      insV.ok && insV.insertedOnWire && !cV.wires.some((w) => w.id === vertWire.id) &&
      solV.valid && approxEqual(Math.abs(solV.measurements.get(insV.component.id).I), 2)
    );

    // 9. Invalid placement (wire too short < 80px) does not modify circuit
    const cShort = new Circuit({ name: 'ShortWire', components: [], wires: [] });
    cShort.addWire(0, 0, 40, 0, false);
    const inv = cShort.placeComponentSmart('resistor', 20, 0, 0, { resistance: 10 }, 'R1', true);
    assert('Phase 11 (Invalid): Short wire (<80px) rejected without mutating circuit', !inv.ok && cShort.components.length === 0 && cShort.wires.length === 1);

    // Prevent putting a wire inside an existing wire
    const cOverlap = new Circuit({ name: 'NoWireOverlap', components: [], wires: [] });
    const origW = cOverlap.addWire(0, 0, 120, 0, false);
    const innerW = cOverlap.addWire(20, 0, 80, 0, true);
    assert(
      'Wire Engine: Cannot put a wire inside an existing wire',
      innerW === null && cOverlap.wires.length === 1 && cOverlap.wires[0].id === origW.id
    );
  }

  // --- Phase 12: Validated interactive wiring model ---
  {
    const c = new Circuit({ components: [], wires: [] });
    const a = c.addComponent('resistor', 0, 0, 0, null, 'RA', false);
    const b = c.addComponent('resistor', 200, 0, 0, null, 'RB', false);
    const aPin = getComponentPins(a)[1];
    const bPin = getComponentPins(b)[0];
    assert('Phase 12: Terminal-to-terminal wire commits', c.connectWire(aPin.x, aPin.y, bPin.x, bPin.y) && c.wires.length === 1);
    assert('Phase 12: Duplicate connection is rejected', !c.connectWire(aPin.x, aPin.y, bPin.x, bPin.y) && c.wires.length === 1);
    assert('Phase 12: Empty-space endpoint is rejected', !c.connectWire(aPin.x, aPin.y, 100, 100) && c.wires.length === 1);
    c.undo();
    assert('Phase 12: Undo removes completed connection', c.wires.length === 0);
    c.redo();
    assert('Phase 12: Redo restores one connection', c.wires.length === 1);

    const branch = c.addComponent('resistor', 100, 100, 90, null, 'RC', false);
    const branchPin = getComponentPins(branch)[0];
    assert('Phase 12: Connection to wire interior splits the wire', c.connectWire(branchPin.x, branchPin.y, 100, 0) && c.wires.length === 3);
    const crossing = new Circuit({ components: [], wires: [] });
    crossing.addWire(-40, 0, 40, 0, false);
    crossing.addWire(0, -40, 0, 40, false);
    assert('Phase 12: Crossings without a shared endpoint stay separate', crossing.extractNetlist().nodes.size === 2);
  }

  // --- Automatic interaction state and pointer handling ---
  {
    const listeners = {};
    const originalWindow = globalThis.window;
    const originalWindowAddEventListener = originalWindow?.addEventListener;
    if (originalWindow) originalWindow.addEventListener = (type, fn) => { listeners[type] = fn; };
    else globalThis.window = { addEventListener: (type, fn) => { listeners[type] = fn; } };
    const canvas = {
      addEventListener() {},
      getBoundingClientRect: () => ({ left: 0, top: 0 })
    };
    const renderer = {
      viewport: { x: 0, y: 0, zoom: 1 },
      screenToWorld: (x, y) => ({ x: (x - renderer.viewport.x) / renderer.viewport.zoom, y: (y - renderer.viewport.y) / renderer.viewport.zoom })
    };
    const circuit = new Circuit({ components: [], wires: [] });
    const first = circuit.addComponent('resistor', 0, 0, 0, null, 'R1', false);
    const second = circuit.addComponent('resistor', 160, 0, 0, null, 'R2', false);
    const notifications = { selection: [], mutated: 0 };
    const editor = new EditorInteraction(canvas, renderer, {
      getCircuit: () => circuit,
      getNetlist: () => circuit.extractNetlist(),
      onPlaceComponent() {},
      onSelectionChange: (selection) => notifications.selection.push(selection),
      onCircuitMutated: () => { notifications.mutated++; },
      onStateChange() {},
      onZoomChange() {}
    });
    const down = (x, y, pointerType = 'mouse', pointerId = 1) => editor._onPointerDown({ clientX: x, clientY: y, pointerId, pointerType, button: 0, shiftKey: false });
    const up = (pointerId = 1) => editor._onPointerUp({ pointerId });

    down(first.x, first.y);
    assert('Interaction: Body click selects the component', editor.selection?.kind === 'component' && editor.selection.id === first.id);
    up();

    const firstPin = getComponentPins(first)[1];
    const secondPin = getComponentPins(second)[0];
    editor.selection = null;
    down(firstPin.x, firstPin.y);
    assert('Interaction: Terminal click starts preview without selecting body', editor.state === 'wiring' && editor.wireStart?.x === firstPin.x && editor.selection === null);
    up();
    down(80, 100);
    assert('Interaction: Invalid empty click keeps wire preview active', editor.state === 'wiring' && circuit.wires.length === 0);
    up();
    down(secondPin.x, secondPin.y);
    assert('Interaction: Valid terminal click completes wire', editor.state === 'idle' && !editor.wireStart && circuit.wires.length === 1);
    up();

    down(first.x, first.y);
    editor._onPointerMove({ clientX: first.x + 20, clientY: first.y, pointerId: 1, pointerType: 'mouse' });
    up();
    assert('Interaction: Dragging component body moves it', first.x === 20 && editor.state === 'idle');

    editor.selection = { kind: 'component', id: first.id };
    down(400, 300);
    assert('Interaction: Empty canvas clears selection and starts panning', editor.selection === null && editor.state === 'panning');
    editor._onPointerMove({ clientX: 420, clientY: 310, pointerId: 1, pointerType: 'mouse' });
    assert('Interaction: Empty canvas drag pans viewport', renderer.viewport.x === 20 && renderer.viewport.y === 10);
    up();

    const movedPin = getComponentPins(first)[1];
    down(movedPin.x * renderer.viewport.zoom + renderer.viewport.x, movedPin.y * renderer.viewport.zoom + renderer.viewport.y);
    listeners.keydown({ key: 'Escape' });
    assert('Interaction: Escape cancels wire preview', editor.state === 'idle' && !editor.wireStart && !editor.wireDraft);

    renderer.viewport.zoom = 0.5;
    down((movedPin.x + 34) * renderer.viewport.zoom + renderer.viewport.x, movedPin.y * renderer.viewport.zoom + renderer.viewport.y, 'touch');
    assert('Interaction: Touch terminal target remains reachable when zoomed out', editor.state === 'wiring');
    listeners.keydown({ key: 'Escape' });
    if (originalWindow) originalWindow.addEventListener = originalWindowAddEventListener;
    else delete globalThis.window;
  }

  // --- Automatic wire routing and endpoint rerouting ---
  {
    const c = new Circuit({ components: [], wires: [] });
    const a = c.addComponent('resistor', 0, 0, 0, null, 'RA', false);
    const b = c.addComponent('resistor', 200, 0, 0, null, 'RB', false);
    c.addComponent('resistor', 100, 0, 0, null, 'OBSTACLE', false);
    const aPin = getComponentPins(a)[1], bPin = getComponentPins(b)[0];
    const route = c.routeWirePath(aPin, bPin);
    assert('Routing: Finds orthogonal path around an intervening component', Boolean(route && route.length > 2 && route.every((point) => point.x !== 100 || Math.abs(point.y) > 34)));
    assert('Routing: Commits obstacle-avoiding path as connected wire segments', c.connectWire(aPin.x, aPin.y, bPin.x, bPin.y) && c.wires.length > 1);
    assert('Routing: Moving a connected endpoint reroutes without breaking the net', c.moveComponent(a.id, 0, 100, false) && c.extractNetlist().componentNodes.get(b.id).p1 === c.extractNetlist().componentNodes.get(a.id).p2);
    assert('Routing: Rotating a connected endpoint preserves its electrical node', c.rotateComponent(a.id, false) && c.extractNetlist().componentNodes.get(b.id).p1 === c.extractNetlist().componentNodes.get(a.id).p2);
    const moveUndo = c.moveComponent(a.id, 0, 0, true);
    c.undo();
    assert('Routing: Undo restores rerouted component and wire geometry', moveUndo && c.components.find((item) => item.id === a.id).y === 100);

    const overlap = new Circuit({ components: [], wires: [] });
    const oa = overlap.addComponent('resistor', 0, 0, 0, null, 'OA', false);
    const ob = overlap.addComponent('resistor', 200, 0, 0, null, 'OB', false);
    overlap.addWire(80, 0, 120, 0, false);
    const op = getComponentPins(oa)[1], oq = getComponentPins(ob)[0];
    const alternative = overlap.routeWirePath(op, oq);
    assert('Routing: Avoids collinear overlap with existing wire', Boolean(alternative && alternative.some((point) => point.y !== 0)));
    overlap.connectWire(op.x, op.y, oq.x, oq.y);
    const overlapNet = overlap.extractNetlist();
    assert('Routing: New route stays electrically separate from avoided wire', overlapNet.componentNodes.get(oa.id).p2 === overlapNet.componentNodes.get(ob.id).p1 && overlapNet.wireNodes.get(overlap.wires[0].id) !== overlapNet.componentNodes.get(oa.id).p2);

    const multi = new Circuit({ components: [], wires: [] });
    const ma = multi.addComponent('resistor', 0, 0, 0, null, 'MA', false);
    const mb = multi.addComponent('resistor', 200, 0, 0, null, 'MB', false);
    multi.addComponent('resistor', 100, 0, 0, null, 'M1', false);
    multi.addComponent('resistor', 100, -40, 0, null, 'M2', false);
    const multiPath = multi.routeWirePath(getComponentPins(ma)[1], getComponentPins(mb)[0]);
    assert('Routing: Routes around multiple aligned obstacles', Boolean(multiPath && multiPath.some((point) => point.y > 0)));
  }

  return results;
}

