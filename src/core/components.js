/**
 * Component catalog and pin definitions for Circute.
 * Every component listed as active has a working mathematical model in the MNA solver.
 */

export const GRID_SIZE = 20;

export const COMPONENT_CATEGORIES = [
  { id: 'sources', label: 'Sources' },
  { id: 'passive', label: 'Passive Components' },
  { id: 'other', label: 'Other Components' }
];

export const COMPONENT_DEFS = {
  ground: {
    type: 'ground',
    name: 'Ground',
    prefix: 'GND',
    category: 'other',
    description: 'Reference node (0 V)',
    pins: [{ id: 'gnd', label: '0V', dx: 0, dy: -20 }],
    defaultProps: {},
    propSchema: []
  },
  junction: {
    type: 'junction',
    name: 'Junction',
    prefix: 'J',
    category: 'other',
    description: 'Explicit wire connection node',
    pins: [{ id: 'j', label: 'J', dx: 0, dy: 0 }],
    defaultProps: {},
    propSchema: []
  },
  resistor: {
    type: 'resistor',
    name: 'Resistor',
    prefix: 'R',
    category: 'passive',
    description: 'Linear ohmic resistor (V = I·R)',
    pins: [
      { id: 'p1', label: '1', dx: -40, dy: 0 },
      { id: 'p2', label: '2', dx: 40, dy: 0 }
    ],
    defaultProps: { resistance: 1000 },
    propSchema: [
      { key: 'resistance', label: 'Resistance', unit: 'Ω', type: 'si', min: 1e-6 }
    ]
  },
  potentiometer: {
    type: 'potentiometer',
    name: 'Potentiometer',
    prefix: 'POT',
    category: 'passive',
    description: '3-terminal variable resistive divider',
    pins: [
      { id: 'p1', label: 'A', dx: -40, dy: 0 },
      { id: 'p2', label: 'B', dx: 40, dy: 0 },
      { id: 'wiper', label: 'W', dx: 0, dy: -40 }
    ],
    defaultProps: { resistance: 10000, position: 0.5 },
    propSchema: [
      { key: 'resistance', label: 'Total Resistance', unit: 'Ω', type: 'si', min: 1e-3 },
      { key: 'position', label: 'Wiper Position (0-1)', unit: '', type: 'number', min: 0.01, max: 0.99, step: 0.05 }
    ]
  },
  capacitor: {
    type: 'capacitor',
    name: 'Capacitor',
    prefix: 'C',
    category: 'passive',
    description: 'Open in DC steady-state; Backward Euler in transient',
    pins: [
      { id: 'p1', label: '+', dx: -40, dy: 0 },
      { id: 'p2', label: '-', dx: 40, dy: 0 }
    ],
    defaultProps: { capacitance: 1e-5 },
    propSchema: [
      { key: 'capacitance', label: 'Capacitance', unit: 'F', type: 'si', min: 1e-12 }
    ]
  },
  inductor: {
    type: 'inductor',
    name: 'Inductor',
    prefix: 'L',
    category: 'passive',
    description: 'Short in DC steady-state; Backward Euler in transient',
    pins: [
      { id: 'p1', label: '1', dx: -40, dy: 0 },
      { id: 'p2', label: '2', dx: 40, dy: 0 }
    ],
    defaultProps: { inductance: 1e-3 },
    propSchema: [
      { key: 'inductance', label: 'Inductance', unit: 'H', type: 'si', min: 1e-12 }
    ]
  },
  dc_voltage: {
    type: 'dc_voltage',
    name: 'DC Voltage Source',
    prefix: 'V',
    category: 'sources',
    description: 'Ideal independent DC voltage source',
    pins: [
      { id: 'pos', label: '+', dx: 0, dy: -40 },
      { id: 'neg', label: '-', dx: 0, dy: 40 }
    ],
    defaultProps: { voltage: 12 },
    propSchema: [
      { key: 'voltage', label: 'Voltage', unit: 'V', type: 'si' }
    ]
  },
  dc_current: {
    type: 'dc_current',
    name: 'DC Current Source',
    prefix: 'I',
    category: 'sources',
    description: 'Ideal independent DC current source (flows - to +)',
    pins: [
      { id: 'pos', label: '+', dx: 0, dy: -40 },
      { id: 'neg', label: '-', dx: 0, dy: 40 }
    ],
    defaultProps: { current: 1 },
    propSchema: [
      { key: 'current', label: 'Current', unit: 'A', type: 'si' }
    ]
  },
  ac_voltage: {
    type: 'ac_voltage',
    name: 'AC Sinusoidal',
    prefix: 'VAC',
    category: 'sources',
    description: 'Sinusoidal source V = Vamp·sin(2πft + φ) + Vdc',
    pins: [
      { id: 'pos', label: '+', dx: 0, dy: -40 },
      { id: 'neg', label: '-', dx: 0, dy: 40 }
    ],
    defaultProps: { amplitude: 5, frequency: 60, offset: 0, phase: 0 },
    propSchema: [
      { key: 'amplitude', label: 'Amplitude', unit: 'V', type: 'si' },
      { key: 'frequency', label: 'Frequency', unit: 'Hz', type: 'si', min: 0.01 },
      { key: 'offset', label: 'DC Offset', unit: 'V', type: 'si' }
    ]
  },
  pulse_voltage: {
    type: 'pulse_voltage',
    name: 'Pulse Source',
    prefix: 'VP',
    category: 'sources',
    hiddenFromLibrary: true,
    description: 'Square/pulse voltage source for transient analysis',
    pins: [
      { id: 'pos', label: '+', dx: 0, dy: -40 },
      { id: 'neg', label: '-', dx: 0, dy: 40 }
    ],
    defaultProps: { vLow: 0, vHigh: 5, frequency: 100, duty: 0.5 },
    propSchema: [
      { key: 'vLow', label: 'Low Voltage', unit: 'V', type: 'si' },
      { key: 'vHigh', label: 'High Voltage', unit: 'V', type: 'si' },
      { key: 'frequency', label: 'Frequency', unit: 'Hz', type: 'si', min: 0.01 },
      { key: 'duty', label: 'Duty Cycle (0-1)', unit: '', type: 'number', min: 0.05, max: 0.95, step: 0.05 }
    ]
  },
  vcvs: {
    type: 'vcvs',
    name: 'VCVS (E)',
    prefix: 'E',
    category: 'sources',
    hiddenFromLibrary: true,
    description: 'Voltage-Controlled Voltage Source: Vout = Gain · (Vctrl+ - Vctrl-)',
    pins: [
      { id: 'outPos', label: 'Out+', dx: 40, dy: -20 },
      { id: 'outNeg', label: 'Out-', dx: 40, dy: 20 },
      { id: 'ctrlPos', label: 'In+', dx: -40, dy: -20 },
      { id: 'ctrlNeg', label: 'In-', dx: -40, dy: 20 }
    ],
    defaultProps: { gain: 2 },
    propSchema: [
      { key: 'gain', label: 'Voltage Gain (Av)', unit: 'V/V', type: 'number', step: 0.5 }
    ]
  },
  vccs: {
    type: 'vccs',
    name: 'VCCS (G)',
    prefix: 'G',
    category: 'sources',
    hiddenFromLibrary: true,
    description: 'Voltage-Controlled Current Source: Iout = gm · (Vctrl+ - Vctrl-)',
    pins: [
      { id: 'outPos', label: 'Out+', dx: 40, dy: -20 },
      { id: 'outNeg', label: 'Out-', dx: 40, dy: 20 },
      { id: 'ctrlPos', label: 'In+', dx: -40, dy: -20 },
      { id: 'ctrlNeg', label: 'In-', dx: -40, dy: 20 }
    ],
    defaultProps: { transconductance: 0.01 },
    propSchema: [
      { key: 'transconductance', label: 'Transconductance (gm)', unit: 'S', type: 'si' }
    ]
  },
  spst_switch: {
    type: 'spst_switch',
    name: 'SPST Switch',
    prefix: 'SW',
    category: 'other',
    description: 'Single-pole single-throw toggle switch',
    pins: [
      { id: 'p1', label: '1', dx: -40, dy: 0 },
      { id: 'p2', label: '2', dx: 40, dy: 0 }
    ],
    defaultProps: { closed: true },
    propSchema: [
      { key: 'closed', label: 'Switch State', unit: '', type: 'boolean' }
    ]
  },
  spdt_switch: {
    type: 'spdt_switch',
    name: 'SPDT Switch',
    prefix: 'SW',
    category: 'other',
    description: 'Single-pole double-throw switch (COM to A or B)',
    pins: [
      { id: 'com', label: 'COM', dx: -40, dy: 0 },
      { id: 'a', label: 'A', dx: 40, dy: -20 },
      { id: 'b', label: 'B', dx: 40, dy: 20 }
    ],
    defaultProps: { position: 'A' },
    propSchema: [
      { key: 'position', label: 'Throw Position', unit: '', type: 'select', options: ['A', 'B'] }
    ]
  },
  diode: {
    type: 'diode',
    name: 'Diode',
    prefix: 'D',
    category: 'other',
    description: 'Nonlinear Shockley diode (Vf ≈ 0.7 V)',
    pins: [
      { id: 'anode', label: 'A', dx: -40, dy: 0 },
      { id: 'cathode', label: 'K', dx: 40, dy: 0 }
    ],
    defaultProps: { is: 1e-12, n: 1.5 },
    propSchema: [
      { key: 'is', label: 'Saturation Current (Is)', unit: 'A', type: 'si', min: 1e-16 },
      { key: 'n', label: 'Ideality Factor (n)', unit: '', type: 'number', min: 1, max: 3, step: 0.1 }
    ]
  },
  led: {
    type: 'led',
    name: 'LED',
    prefix: 'LED',
    category: 'other',
    description: 'Light-Emitting Diode (Vf ≈ 2.0 V)',
    pins: [
      { id: 'anode', label: 'A', dx: -40, dy: 0 },
      { id: 'cathode', label: 'K', dx: 40, dy: 0 }
    ],
    defaultProps: { is: 1e-18, n: 2.2, color: '#3b82f6' },
    propSchema: [
      { key: 'color', label: 'LED Color', unit: '', type: 'select', options: ['#3b82f6', '#10b981', '#ef4444', '#f59e0b'] }
    ]
  }
};

/**
 * Compute world (x, y) coordinates of all pins for a placed component.
 */
export function getComponentPins(comp) {
  const def = COMPONENT_DEFS[comp.type];
  if (!def) return [];
  const rot = ((comp.rotation || 0) % 360 + 360) % 360;
  return def.pins.map((pin) => {
    let rx = pin.dx;
    let ry = pin.dy;
    if (rot === 90) {
      rx = -pin.dy;
      ry = pin.dx;
    } else if (rot === 180) {
      rx = -pin.dx;
      ry = -pin.dy;
    } else if (rot === 270) {
      rx = pin.dy;
      ry = -pin.dx;
    }
    return {
      id: pin.id,
      label: pin.label,
      x: Math.round((comp.x + rx) / GRID_SIZE) * GRID_SIZE,
      y: Math.round((comp.y + ry) / GRID_SIZE) * GRID_SIZE
    };
  });
}

export function snapToGrid(val) {
  return Math.round(val / GRID_SIZE) * GRID_SIZE;
}
