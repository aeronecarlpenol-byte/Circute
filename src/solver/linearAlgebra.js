/**
 * Numerical Linear Algebra Solver for Circute MNA.
 * Gaussian elimination with partial pivoting and singularity detection.
 */

export function solveLinearSystem(A, b, tol = 1e-12) {
  const n = b.length;
  if (n === 0) return { ok: true, x: [] };

  // Deep copy to avoid mutating caller's matrix
  const M = new Array(n);
  const rhs = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    M[i] = Float64Array.from(A[i]);
    rhs[i] = b[i];
  }

  for (let col = 0; col < n; col++) {
    // Partial pivoting: find row with largest absolute value in column
    let maxRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = row;
      }
    }

    if (maxVal < tol || !Number.isFinite(maxVal)) {
      return {
        ok: false,
        reason: 'singular',
        row: col,
        pivot: maxVal
      };
    }

    // Swap rows
    if (maxRow !== col) {
      const tmp = M[col];
      M[col] = M[maxRow];
      M[maxRow] = tmp;
      const tmpB = rhs[col];
      rhs[col] = rhs[maxRow];
      rhs[maxRow] = tmpB;
    }

    // Eliminate below
    const pivot = M[col][col];
    for (let row = col + 1; row < n; row++) {
      const factor = M[row][col] / pivot;
      if (factor === 0) continue;
      M[row][col] = 0;
      for (let k = col + 1; k < n; k++) {
        M[row][k] -= factor * M[col][k];
      }
      rhs[row] -= factor * rhs[col];
    }
  }

  // Back substitution
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let sum = rhs[i];
    for (let j = i + 1; j < n; j++) {
      sum -= M[i][j] * x[j];
    }
    x[i] = sum / M[i][i];
    if (!Number.isFinite(x[i])) {
      return { ok: false, reason: 'non_finite', row: i };
    }
  }

  return { ok: true, x };
}
