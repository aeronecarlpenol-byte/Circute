import { COMPONENT_CATEGORIES, COMPONENT_DEFS } from '../core/components.js';

const MINI_SVGS = {
  ground: '<svg viewBox="0 0 40 24"><path d="M20 2v10M10 12h20M13 16h14M16 20h8"/></svg>',
  junction: '<svg viewBox="0 0 40 24"><path d="M6 12h28M20 3v18"/><circle cx="20" cy="12" r="3.5" fill="currentColor"/></svg>',
  resistor: '<svg viewBox="0 0 40 24"><path d="M2 12h6l3-6 4 12 4-12 4 12 4-12 3 6h8"/></svg>',
  potentiometer: '<svg viewBox="0 0 40 24"><path d="M2 14h6l3-5 4 10 4-10 4 10 4-10 3 5h8M20 2v8M17 7l3 3 3-3"/></svg>',
  capacitor: '<svg viewBox="0 0 40 24"><path d="M2 12h15M17 5v14M23 5v14M23 12h15"/></svg>',
  inductor: '<svg viewBox="0 0 40 24"><path d="M2 12h6a4 4 0 0 1 6 0 4 4 0 0 1 6 0 4 4 0 0 1 6 0 4 4 0 0 1 6 0h6"/></svg>',
  dc_voltage: '<svg viewBox="0 0 40 24"><circle cx="20" cy="12" r="8"/><path d="M20 1v3M20 20v3M18 9h4M20 7v4M18 15h4"/></svg>',
  dc_current: '<svg viewBox="0 0 40 24"><circle cx="20" cy="12" r="8"/><path d="M20 1v3M20 20v3M20 16V8M17 11l3-3 3 3"/></svg>',
  ac_voltage: '<svg viewBox="0 0 40 24"><circle cx="20" cy="12" r="8"/><path d="M15 12c1.5-4 3.5-4 5 0s3.5 4 5 0"/></svg>',
  pulse_voltage: '<svg viewBox="0 0 40 24"><circle cx="20" cy="12" r="8"/><path d="M15 14h3V9h4v5h3"/></svg>',
  vcvs: '<svg viewBox="0 0 40 24"><polygon points="20,4 30,12 20,20 10,12"/><path d="M2 8h11M2 16h11M27 8h11M27 16h11"/></svg>',
  vccs: '<svg viewBox="0 0 40 24"><polygon points="20,4 30,12 20,20 10,12"/><path d="M2 8h11M2 16h11M27 8h11M27 16h11M20 15V9"/></svg>',
  spst_switch: '<svg viewBox="0 0 40 24"><path d="M2 14h11l13-7M27 14h11"/><circle cx="13" cy="14" r="1.5" fill="currentColor"/><circle cx="27" cy="14" r="1.5" fill="currentColor"/></svg>',
  spdt_switch: '<svg viewBox="0 0 40 24"><path d="M2 12h11l13-6M27 6h11M27 18h11"/><circle cx="13" cy="12" r="1.5" fill="currentColor"/><circle cx="27" cy="6" r="1.5" fill="currentColor"/><circle cx="27" cy="18" r="1.5" fill="currentColor"/></svg>',
  diode: '<svg viewBox="0 0 40 24"><path d="M2 12h12M26 12h12M26 6v12"/><polygon points="14,6 14,18 26,12"/></svg>',
  led: '<svg viewBox="0 0 40 24"><path d="M2 14h12M26 14h12M26 8v12M22 6l4-4M27 7l4-4"/><polygon points="14,8 14,20 26,14"/></svg>'
};

export function renderLeftSidebar(container, searchInput, activePlacingType, onSelectComponentType) {
  const renderList = (query = '') => {
    const q = query.trim().toLowerCase();
    container.innerHTML = '';

    for (const cat of COMPONENT_CATEGORIES) {
      const items = Object.values(COMPONENT_DEFS).filter(
        (d) =>
          !d.hiddenFromLibrary &&
          d.category === cat.id &&
          (!q || d.name.toLowerCase().includes(q) || d.description.toLowerCase().includes(q) || d.prefix.toLowerCase().includes(q))
      );
      if (items.length === 0) continue;

      const block = document.createElement('div');
      block.className = 'category-block';

      const title = document.createElement('div');
      title.className = 'category-title';
      title.textContent = cat.label;
      block.appendChild(title);

      const grid = document.createElement('div');
      grid.className = 'component-grid';

      for (const def of items) {
        const btn = document.createElement('button');
        btn.className = `component-item${activePlacingType === def.type ? ' active' : ''}`;
        btn.title = `${def.name} — ${def.description}`;
        btn.draggable = true;
        btn.innerHTML = `${MINI_SVGS[def.type] || ''}<span class="component-item-label">${def.name}</span>`;

        btn.addEventListener('click', () => {
          onSelectComponentType(activePlacingType === def.type ? null : def.type);
        });
        btn.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('text/circute-component', def.type);
        });

        grid.appendChild(btn);
      }

      block.appendChild(grid);
      container.appendChild(block);
    }
  };

  renderList(searchInput.value);
  searchInput.oninput = () => renderList(searchInput.value);
}
