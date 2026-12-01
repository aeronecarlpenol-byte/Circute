/**
 * LocalStorage project management & JSON/PNG export for Circute.
 */

const STORAGE_KEY = 'circute_saved_projects_v1';

export function listSavedProjects() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveProject(circuit) {
  const projects = listSavedProjects();
  const data = {
    ...circuit.toJSON(),
    updatedAt: new Date().toISOString()
  };
  const idx = projects.findIndex((p) => p.id === data.id);
  if (idx >= 0) {
    projects[idx] = data;
  } else {
    projects.unshift(data);
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  return data;
}

export function deleteProject(id) {
  const projects = listSavedProjects().filter((p) => p.id !== id);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  return projects;
}

export function renameProject(id, newName) {
  const projects = listSavedProjects();
  const target = projects.find((p) => p.id === id);
  if (target) {
    target.name = newName;
    target.updatedAt = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  }
  return projects;
}

export function duplicateProject(id) {
  const projects = listSavedProjects();
  const src = projects.find((p) => p.id === id);
  if (!src) return null;
  const copy = {
    ...structuredClone(src),
    id: `ckt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: `${src.name} (Copy)`,
    updatedAt: new Date().toISOString()
  };
  projects.unshift(copy);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  return copy;
}

export function exportCircuitJSON(circuit) {
  const json = JSON.stringify(circuit.toJSON(), null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(circuit.name || 'circuit').replace(/[^a-z0-9_-]/gi, '_')}.circute.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportCanvasPNG(canvas, name = 'circuit') {
  const url = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(name || 'circuit').replace(/[^a-z0-9_-]/gi, '_')}.png`;
  a.click();
}
