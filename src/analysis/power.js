/**
 * Power Analysis & Conservation Verification (ΣP = 0, passive sign convention).
 */
export function analyzePower(circuit, solution) {
  if (!solution || !solution.valid) {
    return { valid: false, items: [], totalSupplied: 0, totalAbsorbed: 0, netSum: 0, balanced: false };
  }

  const items = [];
  let totalSupplied = 0;
  let totalAbsorbed = 0;

  for (const c of circuit.components) {
    const m = solution.measurements.get(c.id);
    if (!m || m.P === undefined) continue;

    // Passive sign convention: P > 0 means absorbed, P < 0 means supplied
    const p = m.P;
    const role = p >= -1e-12 ? 'Absorbed' : 'Supplied';
    if (p >= 0) {
      totalAbsorbed += p;
    } else {
      totalSupplied += -p;
    }

    items.push({
      compId: c.id,
      label: c.label,
      type: c.type,
      V: m.V,
      I: m.I,
      P: p,
      absP: Math.abs(p),
      role
    });
  }

  const netSum = totalAbsorbed - totalSupplied;
  const scale = Math.max(1, totalAbsorbed, totalSupplied);
  const balanced = Math.abs(netSum) <= 1e-6 * scale;

  return {
    valid: true,
    items,
    totalSupplied,
    totalAbsorbed,
    netSum,
    balanced
  };
}
