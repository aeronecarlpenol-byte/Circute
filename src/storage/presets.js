/**
 * Built-in Reference & Mandatory Validation Presets for Circute.
 */

export const PRESET_CIRCUITS = [
  {
    id: 'preset_test1_single',
    name: 'Test 1: Single Resistor (12V, 6Ω)',
    description: 'Mandatory Test 1 — Expected: I = 2 A, V = 12 V, P = 24 W',
    components: [
      { id: 'v1', type: 'dc_voltage', label: 'V1', x: -80, y: 0, rotation: 0, props: { voltage: 12 } },
      { id: 'r1', type: 'resistor', label: 'R1', x: 80, y: 0, rotation: 90, props: { resistance: 6 } },
      { id: 'gnd1', type: 'ground', label: 'GND', x: -80, y: 80, rotation: 0, props: {} }
    ],
    wires: [
      { id: 'w1', x1: -80, y1: -40, x2: 80, y2: -40 },
      { id: 'w2', x1: 80, y1: 40, x2: -80, y2: 40 },
      { id: 'w3', x1: -80, y1: 40, x2: -80, y2: 60 }
    ]
  },
  {
    id: 'preset_test2_series',
    name: 'Test 2: Series Circuit (12V, 2Ω + 4Ω)',
    description: 'Mandatory Test 2 — Expected: Rtot = 6 Ω, I = 2 A, V(R1) = 4 V, V(R2) = 8 V',
    components: [
      { id: 'v1', type: 'dc_voltage', label: 'V1', x: -120, y: 0, rotation: 0, props: { voltage: 12 } },
      { id: 'r1', type: 'resistor', label: 'R1', x: 0, y: -40, rotation: 0, props: { resistance: 2 } },
      { id: 'r2', type: 'resistor', label: 'R2', x: 100, y: 0, rotation: 90, props: { resistance: 4 } },
      { id: 'gnd1', type: 'ground', label: 'GND', x: -120, y: 80, rotation: 0, props: {} }
    ],
    wires: [
      { id: 'w1', x1: -120, y1: -40, x2: -40, y2: -40 },
      { id: 'w2', x1: 40, y1: -40, x2: 100, y2: -40 },
      { id: 'w3', x1: 100, y1: 40, x2: -120, y2: 40 },
      { id: 'w4', x1: -120, y1: 40, x2: -120, y2: 60 }
    ]
  },
  {
    id: 'preset_test3_parallel',
    name: 'Test 3: Parallel Circuit (12V, 6Ω || 3Ω)',
    description: 'Mandatory Test 3 — Expected: I(R1) = 2 A, I(R2) = 4 A, Itot = 6 A',
    components: [
      { id: 'v1', type: 'dc_voltage', label: 'V1', x: -120, y: 0, rotation: 0, props: { voltage: 12 } },
      { id: 'r1', type: 'resistor', label: 'R1', x: 20, y: 0, rotation: 90, props: { resistance: 6 } },
      { id: 'r2', type: 'resistor', label: 'R2', x: 120, y: 0, rotation: 90, props: { resistance: 3 } },
      { id: 'gnd1', type: 'ground', label: 'GND', x: -120, y: 80, rotation: 0, props: {} }
    ],
    wires: [
      { id: 'w1', x1: -120, y1: -40, x2: 20, y2: -40 },
      { id: 'w2', x1: 20, y1: -40, x2: 120, y2: -40 },
      { id: 'w3', x1: 120, y1: 40, x2: 20, y2: 40 },
      { id: 'w4', x1: 20, y1: 40, x2: -120, y2: 40 },
      { id: 'w5', x1: -120, y1: 40, x2: -120, y2: 60 }
    ]
  },
  {
    id: 'preset_test4_mixed',
    name: 'Test 4: Mixed Circuit (12V, 2Ω + 6Ω || 3Ω)',
    description: 'Mandatory Test 4 — Expected: Rtot = 4 Ω, Itot = 3 A, V(R1) = 6 V, I(R2) = 1 A, I(R3) = 2 A',
    components: [
      { id: 'v1', type: 'dc_voltage', label: 'V1', x: -140, y: 0, rotation: 0, props: { voltage: 12 } },
      { id: 'r1', type: 'resistor', label: 'R1', x: -40, y: -40, rotation: 0, props: { resistance: 2 } },
      { id: 'r2', type: 'resistor', label: 'R2', x: 40, y: 0, rotation: 90, props: { resistance: 6 } },
      { id: 'r3', type: 'resistor', label: 'R3', x: 140, y: 0, rotation: 90, props: { resistance: 3 } },
      { id: 'gnd1', type: 'ground', label: 'GND', x: -140, y: 80, rotation: 0, props: {} }
    ],
    wires: [
      { id: 'w1', x1: -140, y1: -40, x2: -80, y2: -40 },
      { id: 'w2', x1: 0, y1: -40, x2: 40, y2: -40 },
      { id: 'w3', x1: 40, y1: -40, x2: 140, y2: -40 },
      { id: 'w4', x1: 140, y1: 40, x2: 40, y2: 40 },
      { id: 'w5', x1: 40, y1: 40, x2: -140, y2: 40 },
      { id: 'w6', x1: -140, y1: 40, x2: -140, y2: 60 }
    ]
  },
  {
    id: 'preset_superposition',
    name: 'Dual-Source Network (Superposition / Thevenin)',
    description: '12V & 6V sources with 3 resistors — ideal for Superposition, Nodal & Thevenin analysis',
    components: [
      { id: 'v1', type: 'dc_voltage', label: 'V1', x: -140, y: 0, rotation: 0, props: { voltage: 12 } },
      { id: 'r1', type: 'resistor', label: 'R1', x: -60, y: -40, rotation: 0, props: { resistance: 4 } },
      { id: 'r2', type: 'resistor', label: 'R2', x: 0, y: 0, rotation: 90, props: { resistance: 6 } },
      { id: 'r3', type: 'resistor', label: 'R3', x: 60, y: -40, rotation: 0, props: { resistance: 3 } },
      { id: 'v2', type: 'dc_voltage', label: 'V2', x: 140, y: 0, rotation: 0, props: { voltage: 6 } },
      { id: 'gnd1', type: 'ground', label: 'GND', x: 0, y: 80, rotation: 0, props: {} }
    ],
    wires: [
      { id: 'w1', x1: -140, y1: -40, x2: -100, y2: -40 },
      { id: 'w2', x1: -20, y1: -40, x2: 0, y2: -40 },
      { id: 'w3', x1: 0, y1: -40, x2: 20, y2: -40 },
      { id: 'w4', x1: 100, y1: -40, x2: 140, y2: -40 },
      { id: 'w5', x1: -140, y1: 40, x2: 0, y2: 40 },
      { id: 'w6', x1: 0, y1: 40, x2: 140, y2: 40 },
      { id: 'w7', x1: 0, y1: 40, x2: 0, y2: 60 }
    ]
  },
  {
    id: 'preset_led_switch',
    name: 'Switched LED Indicator (5V, 220Ω)',
    description: 'Nonlinear LED model with SPST switch and 220 Ω current-limiting resistor',
    components: [
      { id: 'v1', type: 'dc_voltage', label: 'V1', x: -120, y: 0, rotation: 0, props: { voltage: 5 } },
      { id: 'sw1', type: 'spst_switch', label: 'SW1', x: -40, y: -40, rotation: 0, props: { closed: true } },
      { id: 'r1', type: 'resistor', label: 'R1', x: 60, y: -40, rotation: 0, props: { resistance: 220 } },
      { id: 'd1', type: 'led', label: 'LED1', x: 120, y: 0, rotation: 90, props: { is: 1e-18, n: 2.2, color: '#3b82f6' } },
      { id: 'gnd1', type: 'ground', label: 'GND', x: -120, y: 80, rotation: 0, props: {} }
    ],
    wires: [
      { id: 'w1', x1: -120, y1: -40, x2: -80, y2: -40 },
      { id: 'w2', x1: 0, y1: -40, x2: 20, y2: -40 },
      { id: 'w3', x1: 100, y1: -40, x2: 120, y2: -40 },
      { id: 'w4', x1: 120, y1: 40, x2: -120, y2: 40 },
      { id: 'w5', x1: -120, y1: 40, x2: -120, y2: 60 }
    ]
  }
];
