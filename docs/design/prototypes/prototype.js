const root = document.documentElement;
const params = new URLSearchParams(location.search);
const concepts = { a: 'Tool index', b: 'Tool library', c: 'Workflow shelf' };
const concept = Object.hasOwn(concepts, params.get('concept')) ? params.get('concept') : 'b';
root.dataset.concept = concept;
root.dataset.theme = params.get('theme') === 'light' ? 'light' : 'dark';
document.querySelector('#page-title').textContent = concepts[concept];
document.querySelector('#workflows').hidden = concept !== 'c';
document.title = `MyDevTools · ${concepts[concept]}`;

const shapes = {
  brand: ['M3 7l5 5-5 5 M10 19l5-14 M17 7l5 5-5 5'],
  workspace: ['M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z M4 7.5l8 4.5 8-4.5 M12 12v9'],
  dashboard: ['M4 4h7v7H4z M15 4h5v7h-5z M4 15h7v5H4z M15 15h5v5h-5z'],
  library: ['M4 4h4v16H4z M11 4h3v16h-3z M17 5l3-1 3 15-3 1z'],
  chevrons: ['M8 9l4-4 4 4 M8 15l4 4 4-4'],
  settings: ['M4 6h16 M4 12h16 M4 18h16 M8 4v4 M15 10v4 M10 16v4'],
  device: ['M4 5h16v11H4z M9 20h6 M12 16v4'],
  search: ['M15 15l5 5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0z'],
  sun: ['M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5L19 19 M5 19l1.5-1.5 M17.5 6.5L19 5 M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0z'],
  moon: ['M20 15a8.5 8.5 0 0 1-11-11A8.5 8.5 0 1 0 20 15z'],
  check: ['M5 12l4 4L19 6'],
  arrow: ['M4 12h15 M14 7l5 5-5 5'],
  back: ['M20 12H5 M10 7l-5 5 5 5'],
  more: ['M5 12h.2 M12 12h.2 M19 12h.2'],
  pin: ['M9 3h6l-1 6 4 4v2H6v-2l4-4-1-6z M12 15v6'],
  json: ['M9 4H8a2 2 0 0 0-2 2v3l-2 3 2 3v3a2 2 0 0 0 2 2h1 M15 4h1a2 2 0 0 1 2 2v3l2 3-2 3v3a2 2 0 0 1-2 2h-1 M11.8 12h.4'],
  api: ['M3 8h17l-4-4 M21 16H4l4 4 M20 8l-4 4 M4 16l4-4'],
  notes: ['M6 3h12l2 2v14l-2 2H6l-2-2V5l2-2z M8 8h8 M8 12h8 M8 16h5'],
  terminal: ['M3 5h18v14H3z M7 9l3 3-3 3 M13 15h4'],
  tasks: ['M10 6h10 M10 12h10 M10 18h10 M3 5l1.5 1.5L7 4 M3 11l1.5 1.5L7 10 M3 17l1.5 1.5L7 16'],
  data: ['M20 6c0 2-3.6 3.5-8 3.5S4 8 4 6s3.6-3.5 8-3.5S20 4 20 6z M4 6v12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V6 M4 12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5'],
  password: ['M6 10h12l2 2v8H4v-8l2-2z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3'],
  graph: ['M9 6h4 M6 9v6 M14 7l4 8 M9 18h6 M3 3h6v6H3z M13 3h6v6h-6z M3 15h6v6H3z M15 15h6v6h-6z'],
  snippets: ['M8 4h12v13 M16 7H4v13h12z M9 10l-2 3 2 3 M11 10l2 3-2 3'],
  env: ['M4 6h16 M4 12h16 M4 18h16 M8 4v4 M15 10v4 M10 16v4'],
  keys: ['M13 10a5 5 0 1 0-5 5 M13 12l7 7-2 2-2-2-2 1-2-2v-2l-2-2 M8 9h.1'],
  email: ['M3 5h18v14H3z M3 6l9 7 9-7'],
  files: ['M3 7h7l2 2h9v11H3z M16 13v3 M15 13h2'],
  bucket: ['M4 7h16l-2 13H6L4 7z M6 7a6 4 0 0 1 12 0 M10 13h4'],
};

function drawIcons() {
  for (const target of document.querySelectorAll('[data-icon]')) {
    const paths = shapes[target.dataset.icon];
    if (!paths) continue;
    const canvas = target.firstElementChild ?? document.createElement('canvas');
    if (!canvas.parentNode) {
      canvas.width = 72;
      canvas.height = 72;
      canvas.setAttribute('aria-hidden', 'true');
      target.append(canvas);
    }
    const context = canvas.getContext('2d');
    context.setTransform(3, 0, 0, 3, 0, 0);
    context.clearRect(0, 0, 24, 24);
    context.strokeStyle = getComputedStyle(target).color;
    context.lineWidth = target.classList.contains('brand-mark') ? 2.15 : 1.65;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    for (const path of paths) context.stroke(new Path2D(path));
  }
}

const tools = [
  { id: 'json', name: 'JSON Formatter', category: 'Formatters', family: 'code', description: 'Format, validate, and compare JSON payloads.', aliases: 'pretty print inspect payload', example: '{\n  "service": "catalog",\n  "version": 3,\n  "features": ["search", "export"]\n}' },
  { id: 'api', name: 'API Client', category: 'Network & API', family: 'request', description: 'Build HTTP requests and inspect responses.', aliases: 'get post headers rest endpoint curl', example: 'GET /v1/health\nAccept: application/json\n\n200 OK\n{ "status": "ready" }' },
  { id: 'notes', name: 'Notes', category: 'Productivity', family: 'writing', description: 'Keep project notes close to your tools.', aliases: 'markdown editor write documentation', example: 'Release notes\n\n– Check the catalog filters\n– Verify keyboard navigation\n– Capture the Linux build' },
  { id: 'terminal', name: 'Terminal', category: 'Developer', family: 'system', description: 'Open project shells in tabs and split panes.', aliases: 'command shell console pty', example: '$ git status --short\n M README.md\n$' },
  { id: 'data', name: 'Data Explorer', category: 'Database', family: 'data', description: 'Browse connections and query local or remote data.', aliases: 'postgresql mysql mongodb redis firestore elasticsearch browse redis query sql', example: 'SELECT id, name\nFROM projects\nORDER BY name;' },
  { id: 'tasks', name: 'Tasks', category: 'Productivity', family: 'writing', description: 'Plan work with lists, projects, and boards.', aliases: 'kanban todo checklist', example: 'Not started       In progress        Complete\nWrite changelog   Test build         Update docs' },
  { id: 'graph', name: 'JSON Visualizer', category: 'Formatters', family: 'code', description: 'Explore nested JSON as an interactive graph.', aliases: 'tree nodes payload structure', example: 'catalog\n  ├─ version: 3\n  └─ features\n      ├─ search\n      └─ export' },
  { id: 'snippets', name: 'Code Snippets', category: 'Productivity', family: 'code', description: 'Save reusable code and find it by language.', aliases: 'clipboard boilerplate functions', example: 'export function toSlug(value) {\n  return value.trim().toLowerCase().replaceAll(" ", "-");\n}' },
  { id: 'env', name: 'Environment Manager', category: 'Security', family: 'vault', description: 'Organize encrypted .env sets by project.', aliases: 'dotenv variables local development configuration' },
  { id: 'keys', name: 'API Keys', category: 'Security', family: 'vault', description: 'Store keys by project and environment.', aliases: 'credentials token secrets' },
  { id: 'email', name: 'Email Validator', category: 'Security', family: 'request', description: 'Check addresses individually or in bulk.', aliases: 'validate address format' },
  { id: 'password', name: 'Password Manager', category: 'Security', family: 'vault', description: 'Manage credentials in an encrypted vault.', aliases: 'login secret password' },
  { id: 'files', name: 'Files', category: 'Security', family: 'vault', description: 'Encrypt files into portable .mydt archives.', aliases: 'secure files folders encryption' },
  { id: 'bucket', name: 'S3 Drive', category: 'Database', family: 'data', description: 'Browse files in S3-compatible buckets.', aliases: 'aws digitalocean spaces objects storage' },
];
const categories = ['All tools', 'Developer', 'Productivity', 'Formatters', 'Network & API', 'Database', 'Security'];
const recents = [
  { id: 'json', name: 'api-response.json', time: '12m ago' },
  { id: 'api', name: 'GET /v1/health', time: '1h ago' },
  { id: 'notes', name: 'Release notes', time: 'Yesterday' },
];
const pinned = new Set(['json', 'api', 'notes', 'terminal']);
const opened = ['json', 'api'];
let current = null;
let selection = 'All tools';

const getTool = id => tools.find(tool => tool.id === id);
const icon = name => `<span data-icon="${name}"></span>`;
const platformShortcut = /Mac/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';
document.querySelector('[data-shortcut]').textContent = platformShortcut;
const dashboard = document.querySelector('#dashboard');
const toolView = document.querySelector('#tool-view');
const toolList = document.querySelector('#tool-list');
const categoryList = document.querySelector('#categories');
const filter = document.querySelector('#catalog-search');

function rank(query) {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return tools;
  const match = tools.filter(tool => {
    const haystack = `${tool.name} ${tool.description} ${tool.category} ${tool.aliases}`.toLowerCase();
    return words.every(word => haystack.includes(word));
  });
  const fullQuery = words.join(' ');
  const priority = tool => {
    const name = tool.name.toLowerCase();
    if (name === fullQuery) return 0;
    if (name.startsWith(fullQuery)) return 1;
    return 2;
  };
  return match.sort((left, right) => priority(left) - priority(right));
}

function refreshPins() {
  document.querySelector('#pinned-tools').innerHTML = [...pinned].map(id => {
    const tool = getTool(id);
    return `<button class="nav-item" data-open="${tool.id}" title="${tool.name}" ${current === id ? 'aria-current="page"' : ''}>${icon(id)}<span class="rail-label">${tool.name}</span></button>`;
  }).join('');
}

function refreshTabs() {
  const activeTools = opened.length <= 2 ? opened : [...opened].reverse().filter(id => id !== current).slice(0, current ? 1 : 2);
  if (opened.length > 2 && current) activeTools.push(current);
  const hiddenTools = opened.filter(id => !activeTools.includes(id));
  const routes = [{ id: 'home', name: 'Dashboard', glyph: 'dashboard' }, ...opened.filter(id => activeTools.includes(id)).map(id => ({ ...getTool(id), glyph: id }))];
  document.querySelector('#open-tools').innerHTML = routes.map(route => {
    const selected = current === route.id || (!current && route.id === 'home');
    const action = route.id === 'home' ? 'data-home' : `data-open="${route.id}"`;
    return `<button ${action} class="app-tab" title="${route.name}" ${selected ? 'aria-current="page"' : ''}>${icon(route.glyph)}<span class="tab-label">${route.name}</span></button>`;
  }).join('') + (hiddenTools.length ? `<button class="icon-button" popovertarget="tab-overflow" title="More open tools" aria-label="More open tools">${icon('more')}</button>` : '');
  const overflow = document.querySelector('#tab-overflow');
  if (overflow.matches(':popover-open')) overflow.hidePopover();
  overflow.innerHTML = hiddenTools.map(id => `<button class="nav-item" data-open="${id}">${icon(id)}${getTool(id).name}</button>`).join('');
}

function refreshCatalog() {
  const filtered = rank(filter.value).filter(tool => selection === 'All tools' || tool.category === selection);
  document.querySelector('#result-count').textContent = `${filtered.length} ${filtered.length === 1 ? 'tool' : 'tools'}`;
  toolList.innerHTML = filtered.map(tool => {
    const isPinned = pinned.has(tool.id);
    return `<article class="tool-card" data-family="${tool.family}">
      <button class="tool-open" data-open="${tool.id}">
        <span class="tool-glyph">${icon(tool.id)}</span>
        <span class="tool-copy"><span class="tool-name">${tool.name}</span><span class="tool-description">${tool.description}</span><span class="tool-category">${tool.category}</span></span>
      </button>
      <button class="icon-button pin" data-pin="${tool.id}" aria-pressed="${isPinned}" aria-label="${isPinned ? 'Unpin' : 'Pin'} ${tool.name}" title="${isPinned ? 'Unpin' : 'Pin'} ${tool.name}">${icon('pin')}</button>
    </article>`;
  }).join('') || '<p class="empty"><strong>No matching tools</strong>Try a different phrase or choose another category.</p>';
  for (const button of categoryList.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.category === selection));
  drawIcons();
}

categoryList.innerHTML = categories.map(category =>
  `<button class="category" data-category="${category}">${category}</button>`
).join('');
document.querySelector('#recent-list').innerHTML = recents.map(recent => `
  <button class="recent-link" data-open="${recent.id}" title="${recent.name}">
    ${icon(recent.id)}
    <span class="recent-copy"><strong>${recent.name}</strong><small>${getTool(recent.id).name}</small></span>
    <span class="recent-time">${recent.time}</span>
  </button>`).join('');
document.querySelector('#workflow-list').innerHTML = `
  <button class="workflow" data-open="json" data-family="code">
    <span><strong>Format a JSON payload</strong><small>JSON Formatter ${icon('arrow')}</small></span>
    <code class="artifact"><span class="artifact-head">api-response.json</span>{<br>&nbsp; "status": <em>"ready"</em>,<br>&nbsp; "version": <em>3</em><br>}</code>
  </button>
  <button class="workflow" data-open="api" data-family="request">
    <span><strong>Inspect an API response</strong><small>API Client ${icon('arrow')}</small></span>
    <code class="artifact"><span class="artifact-head"><em>GET</em> /v1/health</span><em>200 OK</em><br>Content-Type:<br>application/json<br>&nbsp;</code>
  </button>`;

function showDashboard() {
  current = null;
  dashboard.hidden = false;
  toolView.hidden = true;
  document.querySelector('[data-dashboard]').setAttribute('aria-current', 'page');
  refreshPins();
  refreshTabs();
  drawIcons();
}

function openTool(id) {
  const tool = getTool(id);
  if (!tool) return;
  current = id;
  if (!opened.includes(id)) opened.push(id);
  dashboard.hidden = true;
  toolView.hidden = false;
  toolView.innerHTML = `<button class="utility-button" data-home>${icon('back')} Dashboard</button>
    <h1 id="tool-title" tabindex="-1">${tool.name}</h1><p>${tool.description}</p>
    ${tool.example ? '<section class="example"><h2>Sample</h2><pre></pre></section>' : ''}`;
  if (tool.example) toolView.querySelector('pre').textContent = tool.example;
  document.querySelector('[data-dashboard]').removeAttribute('aria-current');
  refreshPins();
  refreshTabs();
  drawIcons();
  toolView.querySelector('h1').focus();
}

function applyTheme() {
  document.querySelector('#switch-theme [data-icon]').dataset.icon = root.dataset.theme === 'dark' ? 'sun' : 'moon';
  for (const link of document.querySelectorAll('[data-concept-link]')) {
    link.href = `?concept=${link.dataset.conceptLink}&theme=${root.dataset.theme}`;
    if (link.dataset.conceptLink === concept) link.setAttribute('aria-current', 'page');
  }
  drawIcons();
}
function toggleTheme() {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
}
applyTheme();
document.querySelector('#switch-theme').addEventListener('click', toggleTheme);
document.querySelector('#preferences-theme').addEventListener('click', toggleTheme);
filter.addEventListener('input', refreshCatalog);

const command = document.querySelector('#command');
const commandInput = document.querySelector('#command-search');
const commandResults = document.querySelector('#command-results');
let commandIndex = 0;
let commandTools = [];
let previousFocus;
let commandDestination;

function highlightOption() {
  const items = [...commandResults.querySelectorAll('[role="option"]')];
  for (const [index, item] of items.entries()) item.setAttribute('aria-selected', String(index === commandIndex));
  const active = items[commandIndex];
  if (active) {
    commandInput.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  } else {
    commandInput.removeAttribute('aria-activedescendant');
  }
  drawIcons();
}

function refreshCommand() {
  commandIndex = 0;
  commandTools = rank(commandInput.value);
  commandResults.innerHTML = commandTools.map(tool => `
    <button id="option-${tool.id}" class="command-result" role="option" tabindex="-1" data-pick="${tool.id}">
      ${icon(tool.id)}<span>${tool.name}</span><small>${tool.category}</small>
    </button>`).join('') || '<p class="empty">No matching tools.</p>';
  highlightOption();
}

function openCommand() {
  if (command.open) return;
  previousFocus = document.activeElement;
  commandDestination = null;
  commandInput.value = '';
  command.showModal();
  refreshCommand();
  commandInput.focus();
}

commandInput.addEventListener('input', refreshCommand);
commandInput.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    command.close();
    return;
  }
  const direction = { ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (direction && commandTools.length) {
    event.preventDefault();
    commandIndex = (commandIndex + direction + commandTools.length) % commandTools.length;
    highlightOption();
  }
  if (event.key === 'Enter' && commandTools[commandIndex]) {
    event.preventDefault();
    commandDestination = commandTools[commandIndex].id;
    command.close();
  }
});
command.addEventListener('close', () => {
  if (commandDestination) openTool(commandDestination);
  else previousFocus?.focus();
});

document.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (command.open) command.close();
    else openCommand();
  }
});

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.matches('#open-command')) openCommand();
  if (button.hasAttribute('data-home')) {
    const returning = Boolean(current);
    showDashboard();
    if (returning) document.querySelector('[data-dashboard]').focus();
  }
  if (button.hasAttribute('data-browse')) {
    if (current) showDashboard();
    filter.focus();
    document.querySelector('#catalog').scrollIntoView({ block: 'nearest' });
  }
  if (button.dataset.open) openTool(button.dataset.open);
  if (button.dataset.category) {
    selection = button.dataset.category;
    refreshCatalog();
  }
  if (button.dataset.pin) {
    const id = button.dataset.pin;
    if (pinned.has(id)) pinned.delete(id);
    else pinned.add(id);
    refreshPins();
    refreshCatalog();
    document.querySelector(`[data-pin="${id}"]`).focus();
  }
  if (button.dataset.pick) {
    commandDestination = button.dataset.pick;
    command.close();
  }
});

showDashboard();
refreshCatalog();
