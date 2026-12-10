/**
 * graph.js — the prerequisite map.
 *
 * A deterministic layered layout (one column per course level, barycentre
 * ordering inside each column) instead of a force simulation: the same graph
 * always looks the same, which is what makes it readable as a map.
 */

const NODE_W = 92;
const NODE_H = 30;
const COL_GAP = 132;
const MARGIN_X = 28;
const MARGIN_Y = 34;
const HEIGHT = 812;

const LEVELS = [100, 200, 300, 400];

export function createGraph({ svg, onSelect, onHover }) {
  let layout = null;
  let current = null;

  function compute(courses, edges) {
    const byLevel = new Map(LEVELS.map((level) => [level, []]));
    for (const course of courses) {
      const level = LEVELS.includes(course.level) ? course.level : LEVELS[LEVELS.length - 1];
      byLevel.get(level).push(course);
    }
    const positions = new Map();
    byLevel.forEach((list, level) => {
      const x = MARGIN_X + LEVELS.indexOf(level) * (NODE_W + COL_GAP);
      list.sort((a, b) => a.code.localeCompare(b.code));
      list.forEach((course, index) => {
        positions.set(course.code, { x, y: 0, order: index, level });
      });
    });

    const parents = new Map();
    const children = new Map();
    for (const edge of edges) {
      if (!parents.has(edge.to)) parents.set(edge.to, []);
      parents.get(edge.to).push(edge.from);
      if (!children.has(edge.from)) children.set(edge.from, []);
      children.get(edge.from).push(edge.to);
    }

    // Three barycentre sweeps: left-to-right, right-to-left, left-to-right.
    for (let sweep = 0; sweep < 3; sweep += 1) {
      const order = sweep % 2 === 0 ? LEVELS : [...LEVELS].reverse();
      for (const level of order) {
        const list = byLevel.get(level);
        const neighbourLevel = sweep % 2 === 0 ? LEVELS[LEVELS.indexOf(level) - 1] : LEVELS[LEVELS.indexOf(level) + 1];
        const scores = new Map();
        for (const course of list) {
          const neighbours =
            sweep % 2 === 0 ? parents.get(course.code) ?? [] : children.get(course.code) ?? [];
          const values = neighbours
            .map((code) => positions.get(code))
            .filter((position) => position && position.level === neighbourLevel)
            .map((position) => position.order);
          scores.set(course.code, values.length ? values.reduce((a, b) => a + b, 0) / values.length : course.code.charCodeAt(0));
        }
        list.sort((a, b) => (scores.get(a.code) ?? 0) - (scores.get(b.code) ?? 0));
        list.forEach((course, index) => {
          positions.get(course.code).order = index;
        });
      }
    }

    const maxCount = Math.max(...[...byLevel.values()].map((list) => list.length));
    const rowGap = (HEIGHT - 2 * MARGIN_Y - NODE_H) / Math.max(1, maxCount - 1);
    byLevel.forEach((list) => {
      // Spread each column over the full height, centred.
      const span = rowGap * (list.length - 1);
      const offset = (HEIGHT - 2 * MARGIN_Y - NODE_H - span) / 2;
      list.forEach((course, index) => {
        const position = positions.get(course.code);
        position.y = MARGIN_Y + offset + index * rowGap;
      });
    });

    const width = MARGIN_X * 2 + LEVELS.length * NODE_W + (LEVELS.length - 1) * COL_GAP;
    return { positions, parents, children, width, height: HEIGHT };
  }

  function edgePath(from, to) {
    const x1 = from.x + NODE_W;
    const y1 = from.y + NODE_H / 2;
    const x2 = to.x;
    const y2 = to.y + NODE_H / 2;
    const mid = (x1 + x2) / 2;
    const bend = Math.max(28, Math.abs(x2 - x1) * 0.32);
    return `M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}`;
  }

  function relatedSets(code) {
    if (!layout || !code) return null;
    const ancestors = new Set();
    const stack = [...(layout.parents.get(code) ?? [])];
    while (stack.length) {
      const next = stack.pop();
      if (ancestors.has(next)) continue;
      ancestors.add(next);
      stack.push(...(layout.parents.get(next) ?? []));
    }
    const descendants = new Set();
    const queue = [...(layout.children.get(code) ?? [])];
    while (queue.length) {
      const next = queue.pop();
      if (descendants.has(next)) continue;
      descendants.add(next);
      queue.push(...(layout.children.get(next) ?? []));
    }
    return { ancestors, descendants };
  }

  function render({ courses, edges, statusOf, selected, hovered }) {
    layout = compute(courses, edges);
    current = courses;
    const { positions, width, height } = layout;
    const related = relatedSets(selected) ?? { ancestors: new Set(), descendants: new Set() };
    const focus = hovered && hovered !== selected ? relatedSets(hovered) : null;

    const edgeMarkup = edges
      .map((edge) => {
        const from = positions.get(edge.from);
        const to = positions.get(edge.to);
        if (!from || !to) return '';
        const path = edgePath(from, to);
        const inAncestors = edge.to === selected || related.ancestors.has(edge.to);
        const pathEdge = inAncestors && (edge.from === selected || related.ancestors.has(edge.from));
        const unlockEdge =
          (edge.from === selected || related.descendants.has(edge.from)) &&
          (edge.to === selected || related.descendants.has(edge.to));
        const hoveredEdge =
          focus && ((focus.ancestors.has(edge.from) || focus.ancestors.has(edge.to)) ||
            (focus.descendants.has(edge.from) || focus.descendants.has(edge.to)));
        const classes = ['edge'];
        if (pathEdge) classes.push('edge-prereq');
        if (unlockEdge) classes.push('edge-unlock');
        if (hoveredEdge) classes.push('edge-hover');
        if (!pathEdge && !unlockEdge && (selected || hovered)) classes.push('edge-dim');
        return `<path class="${classes.join(' ')}" d="${path}" data-from="${edge.from}" data-to="${edge.to}" />`;
      })
      .join('');

    const nodeMarkup = courses
      .map((course) => {
        const position = positions.get(course.code);
        if (!position) return '';
        const status = statusOf(course.code);
        const classes = ['node', `node-${status.status}`];
        if (course.code === selected) classes.push('node-selected');
        if (course.code === hovered) classes.push('node-hover');
        if (
          selected &&
          course.code !== selected &&
          !related.ancestors.has(course.code) &&
          !related.descendants.has(course.code)
        ) {
          classes.push('node-dim');
        }
        if (related.ancestors.has(course.code)) classes.push('node-ancestor');
        if (related.descendants.has(course.code)) classes.push('node-descendant');
        return `<g class="${classes.join(' ')}" transform="translate(${position.x} ${position.y})"
                   data-code="${course.code}" tabindex="0" role="button"
                   aria-label="${course.code} ${escapeAttr(course.title)} — ${status.label}">
            <rect width="${NODE_W}" height="${NODE_H}" rx="7" />
            <circle cx="12" cy="${NODE_H / 2}" r="3.4" />
            <text x="24" y="${NODE_H / 2 + 4}">${course.code}</text>
          </g>`;
      })
      .join('');

    const levelMarkup = LEVELS.map((level, index) => {
      const x = MARGIN_X + index * (NODE_W + COL_GAP);
      return `<text class="level-label" x="${x}" y="18">${level}-level</text>`;
    }).join('');

    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.innerHTML = `<g class="levels">${levelMarkup}</g><g class="edges">${edgeMarkup}</g><g class="nodes">${nodeMarkup}</g>`;

    for (const element of svg.querySelectorAll('.node')) {
      element.addEventListener('click', () => onSelect(element.dataset.code));
      element.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(element.dataset.code);
        }
      });
      element.addEventListener('mouseenter', () => onHover?.(element.dataset.code));
      element.addEventListener('mouseleave', () => onHover?.(null));
    }
  }

  function reveal(code) {
    const element = svg.querySelector(`.node[data-code="${code}"]`);
    element?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }

  return { render, reveal, get courses() { return current; } };
}

function escapeAttr(value) {
  return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
