export const linksWidget = {
  id: 'links',
  title: 'Quick Links',
  description: 'External apps and legacy control pages',

  mount(container, ctx) {
    const header = document.createElement('div');
    header.className = 'widget-header';
    const titleEl = document.createElement('h2');
    titleEl.className = 'widget-title';
    titleEl.textContent = 'Quick Links';
    header.appendChild(titleEl);

    const grid = document.createElement('div');
    grid.className = 'links-grid';

    const links = ctx.config.dashboard?.links || [];
    if (links.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.textContent = 'No quick links configured.';
      container.append(header, empty);
      return { refresh() {}, destroy() {} };
    }

    for (const item of links) {
      const a = document.createElement('a');
      a.className = 'link-card';
      a.href = item.url;
      if (item.external) {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }

      const label = document.createElement('span');
      label.textContent = item.label;
      const arrow = document.createElement('span');
      arrow.textContent = item.external ? '↗' : '→';
      arrow.setAttribute('aria-hidden', 'true');

      a.append(label, arrow);
      grid.appendChild(a);
    }

    container.append(header, grid);

    return {
      refresh() {},
      destroy() {},
    };
  },
};
