# Circute

**Understand Every Connection.**  
Interactive Electrical Circuit Simulator · Engineered by **Aerone Carl Peñol**

## Overview

Circute is a web-based electrical circuit simulator powered by a Modified Nodal Analysis (MNA) solver. Draw circuits from scratch, inspect individual resistor measurements ($R, V, I, P, V_1, V_2$), verify KCL/KVL, compute Thevenin & Norton equivalents, and analyze power conservation ($\sum P = 0$) in real time.

## Features

- **Interactive Schematic Editor**: Grid-based placement, orthogonal wire routing, explicit junction handling, zoom/pan, undo/redo, and desktop/mobile support.
- **Modified Nodal Analysis (MNA) Solver**: Supports linear DC networks, dependent sources (VCVS, VCCS), nonlinear diodes/LEDs (Newton-Raphson), switches, potentiometers, and transient Backward Euler simulation for capacitors, inductors, AC, and pulse sources.
- **Individual Resistor Measurements**: Live calculation of $R$, $V_R = V_1 - V_2$, $I_R = (V_1 - V_2)/R$, $P_R = V_R \times I_R$, polarity, and current direction.
- **Node Inspector & KCL Verification**: Inspect node voltages, connected branches, entering/leaving currents, and numerical KCL balance.
- **Analysis Center**: Ohm's Law, KCL, KVL, Series/Parallel Resistance, Voltage/Current Division, Nodal Analysis, Mesh Analysis, Source Transformation, Superposition, Thevenin & Norton Equivalents, and Maximum Power Transfer.
- **Power Analysis & Diagnostics**: Real-time $\sum P = 0$ verification and actionable detection of missing ground, floating nodes, open pins, short circuits, and singular matrices.
- **Project Management**: Save/load circuits in local storage, export/import `.circute.json`, and export `.png` schematic diagrams.

## Running Locally

Serve the repository with any static HTTP server (ES modules require HTTP):

```bash
python -m http.server 4173
```

Then open `http://localhost:4173/index.html` for the simulator or `http://localhost:4173/tests.html` for the mathematical validation suite (29/29 passing tests).
