import { COMPONENT_DEFS } from '../core/components.js';

/**
 * Circuit diagnostics engine.
 * Detects topological, component value, and solver issues before/after MNA.
 */
export function runPreSolveDiagnostics(circuit, netlist) {
  const diagnostics = [];
  let hasFatal = false;

  if (circuit.components.length === 0) {
    diagnostics.push({
      severity: 'info',
      code: 'EMPTY_CIRCUIT',
      title: 'Empty workspace',
      message: 'No components placed on the schematic.',
      fix: 'Add a voltage source, resistor, and ground reference from the left sidebar.'
    });
    return { diagnostics, hasFatal: true };
  }

  // 1. Missing ground reference
  if (!netlist.hasGround) {
    hasFatal = true;
    diagnostics.push({
      severity: 'error',
      code: 'MISSING_GROUND',
      title: 'Missing ground reference',
      message: 'Circuit has no Ground (0 V) node. MNA requires a reference node to solve node voltages.',
      fix: 'Place a Ground component and connect it to your reference node.'
    });
  }

  // 2. Invalid component values & zero-ohm resistors
  for (const c of circuit.components) {
    if (c.type === 'resistor') {
      const r = c.props.resistance;
      if (typeof r !== 'number' || !Number.isFinite(r)) {
        hasFatal = true;
        diagnostics.push({
          severity: 'error',
          code: 'INVALID_RESISTANCE',
          title: `Invalid resistance on ${c.label}`,
          message: `Resistance value is not a valid finite number.`,
          fix: `Set ${c.label} resistance to a positive value (e.g. 100 Ω).`,
          compId: c.id
        });
      } else if (r < 0) {
        hasFatal = true;
        diagnostics.push({
          severity: 'error',
          code: 'NEGATIVE_RESISTANCE',
          title: `Negative resistance on ${c.label}`,
          message: `${c.label} has resistance ${r} Ω, which is non-physical for a passive resistor.`,
          fix: `Change ${c.label} to a positive resistance > 0 Ω.`,
          compId: c.id
        });
      } else if (r === 0) {
        hasFatal = true;
        diagnostics.push({
          severity: 'error',
          code: 'ZERO_OHM_RESISTOR',
          title: `Zero-ohm resistor (${c.label})`,
          message: `${c.label} is set to 0 Ω, which creates an ideal short and undefined conductance (1/0).`,
          fix: `Use a small positive resistance (e.g. 0.001 Ω) or replace ${c.label} with a wire.`,
          compId: c.id
        });
      }
    } else if (c.type === 'potentiometer') {
      const r = c.props.resistance;
      if (typeof r !== 'number' || !Number.isFinite(r) || r <= 0) {
        hasFatal = true;
        diagnostics.push({
          severity: 'error',
          code: 'INVALID_RESISTANCE',
          title: `Invalid resistance on ${c.label}`,
          message: `${c.label} total resistance must be > 0 Ω.`,
          fix: `Set ${c.label} resistance to a positive value.`,
          compId: c.id
        });
      }
    }
  }

  // 3. Unconnected terminals, broken wires, isolated components, invalid junctions, disconnected networks
  for (const pin of netlist.unconnectedPins) {
    diagnostics.push({
      severity: 'warning',
      code: 'UNCONNECTED_TERMINAL',
      title: `Unconnected terminal: ${pin.compLabel}.${pin.pinLabel}`,
      message: `Pin ${pin.pinLabel} of ${pin.compLabel} is not connected to any wire or component.`,
      fix: `Connect ${pin.compLabel} terminal ${pin.pinLabel} using the Wire tool (W).`,
      compId: pin.compId
    });
  }

  for (const bw of netlist.brokenWires || []) {
    diagnostics.push({
      severity: 'warning',
      code: 'BROKEN_WIRE',
      title: 'Broken / dangling wire',
      message: `Wire has an open endpoint not attached to any component terminal or junction.`,
      fix: `Extend the wire to a terminal/junction or delete the dangling wire.`,
      wireId: bw.wireId
    });
  }

  for (const ic of netlist.isolatedComponents || []) {
    diagnostics.push({
      severity: 'warning',
      code: 'ISOLATED_COMPONENT',
      title: `Isolated component: ${ic.label}`,
      message: `${ic.label} has no connected terminals and is isolated from the circuit.`,
      fix: `Wire ${ic.label} into your circuit or remove it.`,
      compId: ic.compId
    });
  }

  for (const ij of netlist.invalidJunctions || []) {
    diagnostics.push({
      severity: 'warning',
      code: 'INVALID_JUNCTION',
      title: `Invalid junction: ${ij.label}`,
      message: `Junction ${ij.label} has fewer than 2 connected wires or pins.`,
      fix: `Connect at least two wires/pins at ${ij.label} or delete it.`,
      compId: ij.compId
    });
  }

  if ((netlist.networks || []).length > 1) {
    diagnostics.push({
      severity: 'warning',
      code: 'DISCONNECTED_NETWORKS',
      title: `Multiple disconnected networks (${netlist.networks.length})`,
      message: `The schematic contains ${netlist.networks.length} separate electrical networks that do not share a connection.`,
      fix: `Connect the separate subcircuits or remove unused components.`
    });
  }

  // 4. Short-circuited voltage source (both pins on same node) & contradictory parallel voltage sources
  const vSources = circuit.components.filter((c) =>
    ['dc_voltage', 'ac_voltage', 'pulse_voltage'].includes(c.type)
  );
  const pairVoltageMap = new Map();

  for (const vs of vSources) {
    const nodes = netlist.componentNodes.get(vs.id);
    if (!nodes) continue;
    const nPos = nodes.pos;
    const nNeg = nodes.neg;

    if (nPos === nNeg) {
      hasFatal = true;
      diagnostics.push({
        severity: 'error',
        code: 'SHORT_CIRCUIT_SOURCE',
        title: `Short circuit across ${vs.label}`,
        message: `Both terminals of ${vs.label} are connected to the same electrical node (${nPos === 0 ? 'GND' : 'N' + nPos}).`,
        fix: `Remove the shorting wire or insert a load resistor in series with ${vs.label}.`,
        compId: vs.id
      });
      continue;
    }

    if (vs.type === 'dc_voltage') {
      const key = nPos < nNeg ? `${nPos}:${nNeg}` : `${nNeg}:${nPos}`;
      const signedV = nPos < nNeg ? vs.props.voltage : -vs.props.voltage;
      if (pairVoltageMap.has(key)) {
        const prev = pairVoltageMap.get(key);
        if (Math.abs(prev.signedV - signedV) > 1e-9) {
          hasFatal = true;
          diagnostics.push({
            severity: 'error',
            code: 'CONTRADICTORY_VOLTAGE_SOURCES',
            title: `Contradictory parallel voltage sources (${prev.label} & ${vs.label})`,
            message: `${prev.label} and ${vs.label} are connected in parallel across the same nodes with conflicting voltages.`,
            fix: `Add series resistance to each source or remove one of the conflicting voltage sources.`,
            compId: vs.id
          });
        } else {
          hasFatal = true;
          diagnostics.push({
            severity: 'error',
            code: 'REDUNDANT_VOLTAGE_SOURCES',
            title: `Parallel ideal voltage sources (${prev.label} & ${vs.label})`,
            message: `Two ideal voltage sources in parallel create a singular MNA loop (current distribution is indeterminate).`,
            fix: `Add a small series resistor to one source or remove the redundant source.`,
            compId: vs.id
          });
        }
      } else {
        pairVoltageMap.set(key, { label: vs.label, signedV });
      }
    }
  }

  // 5. Floating nodes (unreachable from ground via active circuit elements)
  if (netlist.hasGround) {
    const adj = new Map();
    const addEdge = (a, b) => {
      if (a === undefined || b === undefined) return;
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a).add(b);
      adj.get(b).add(a);
    };

    for (const c of circuit.components) {
      if (c.type === 'ground' || c.type === 'junction') continue;
      if (c.type === 'spst_switch' && !c.props.closed) continue;
      if (c.type === 'capacitor') continue; // DC open circuit
      const nodes = netlist.componentNodes.get(c.id);
      if (!nodes) continue;
      const nodeVals = Object.values(nodes);
      for (let i = 0; i < nodeVals.length; i++) {
        for (let j = i + 1; j < nodeVals.length; j++) {
          addEdge(nodeVals[i], nodeVals[j]);
        }
      }
    }

    const visited = new Set([0]);
    const queue = [0];
    while (queue.length > 0) {
      const curr = queue.shift();
      const neighbors = adj.get(curr);
      if (!neighbors) continue;
      for (const nxt of neighbors) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }

    for (const [nid, nodeInfo] of netlist.nodes.entries()) {
      if (nid !== 0 && !visited.has(nid)) {
        // Only warn/error if there's an actual component pin on this node
        const realPins = nodeInfo.pins.filter((p) => p.compType !== 'junction');
        if (realPins.length > 0) {
          diagnostics.push({
            severity: 'warning',
            code: 'FLOATING_NODE',
            title: `Floating node ${nodeInfo.label}`,
            message: `Node ${nodeInfo.label} has no DC path to Ground (0 V).`,
            fix: `Connect ${nodeInfo.label} to the rest of the circuit or add a path to Ground.`,
            nodeId: nid
          });
        }
      }
    }
  }

  return { diagnostics, hasFatal };
}
