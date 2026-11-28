/** Original vocabulary, matching and first-occurrence annotation; scoped to this surface. */
import { h } from '../details.js';
const TERMS: readonly (readonly string[])[] = [
  [
    'API', 
    'The way programs talk to each other: one asks for something (prices, an order) and the other answers.', 
    'API', 
    'APIs', 
    'API client'
  ],
  [
    'Endpoint', 
    'One specific request the app can receive, like "mark this order shipped"; each has its own web address.', 
    'endpoint', 
    'endpoints'
  ],
  [
    'Webhook', 
    'A message another service sends your app automatically when something happens there, like "a payment went through".', 
    'webhook', 
    'webhooks'
  ],
  [
    'Server', 
    'A computer in the cloud that runs your app\'s behind-the-scenes work and answers requests from the screens.', 
    'server', 
    'servers', 
    'main server'
  ],
  [
    'Frontend', 
    'The part of the app people see and click: the screens, buttons and forms in the browser.', 
    'frontend', 
    'front end', 
    'front-end'
  ],
  [
    'Backend', 
    'The behind-the-scenes part of the app that stores the records, applies the rules and talks to other services.', 
    'backend', 
    'back end', 
    'back-end'
  ],
  [
    'Database', 
    'Where the app keeps its records (products, orders, customers) so nothing is lost when it restarts.', 
    'database', 
    'databases', 
    'DB'
  ],
  [
    'Record', 
    'One saved entry in the database, like a single order or customer; a table is the list of all records of one kind.', 
    'database record', 
    'database records', 
    'database table', 
    'database tables'
  ],
  [
    'Model', 
    'In code, a model describes how one kind of record (an order, a customer) is stored in the database.', 
    'model', 
    'models', 
    'ORM', 
    'ORM model', 
    'ORM models', 
    'data model'
  ],
  [
    'Query', 
    'A question the app asks the database, like "all orders from today that haven\'t shipped".', 
    'query', 
    'queries'
  ],
  [
    'Queue', 
    'A waiting line of tasks; work is dropped in and handled one by one in the background so nothing gets lost.', 
    'queue', 
    'queues', 
    'queued', 
    'outbox', 
    'message queue'
  ],
  [
    'Background job', 
    'A task that runs on its own behind the scenes, so people don\'t have to wait for it on screen.', 
    'background job', 
    'background jobs', 
    'background task', 
    'background tasks', 
    'worker', 
    'workers'
  ],
  [
    'Scheduled job', 
    'A task that runs automatically on a timetable, like every hour or every night.', 
    'cron', 
    'cron job', 
    'cron jobs', 
    'scheduled job', 
    'scheduled jobs', 
    'scheduler'
  ],
  [
    'Environment variable', 
    'A setting stored outside the code, such as which database or account to use, so it can differ between test and live.', 
    'environment variable', 
    'environment variables', 
    'env var', 
    'env vars', 
    '.env'
  ],
  [
    'Secret', 
    'A password or key the app uses to sign in to another service; it must never be shared or put in the code.', 
    'secret', 
    'secrets', 
    'API key', 
    'API keys', 
    'credentials'
  ],
  [
    'Deploy', 
    'Putting a new version of the app live so people start using it.', 
    'deploy', 
    'deploys', 
    'deployed', 
    'deployment', 
    'deployments'
  ],
  [
    'Migration', 
    'A one-time change to how records are stored, like adding a new field to every order.', 
    'migration', 
    'migrations'
  ],
  [
    'Cache', 
    'A saved copy of something kept close by so it loads faster instead of being worked out again.', 
    'cache', 
    'cached', 
    'caching'
  ],
  [
    'Sign-in', 
    'Checking who someone is (usually with a password) before letting them in.', 
    'auth', 
    'authentication', 
    'login', 
    'log in', 
    'sign-in', 
    'sign in'
  ],
  [
    'Permissions', 
    'The rules for who is allowed to do what, like only managers issuing refunds.', 
    'permissions', 
    'authorization', 
    'roles', 
    'RBAC'
  ],
  [
    'Session', 
    'How the app remembers you are signed in, so you don\'t have to type your password on every screen.', 
    'session', 
    'sessions'
  ],
  [
    'Token', 
    'A temporary digital pass the app hands out after sign-in and checks on every request.', 
    'token', 
    'tokens', 
    'bearer token', 
    'access token'
  ],
  ['SDK', 'A ready-made kit of code a company provides so apps can talk to its service more easily.', 'SDK', 'SDKs'],
  [
    'Repository', 
    'The folder that holds all of a project\'s code and its full history of changes.', 
    'repository', 
    'repositories', 
    'repo', 
    'repos'
  ],
  [
    'Component', 
    'A reusable building block of the screens, like a button, a table or a whole product editor.', 
    'component', 
    'components'
  ],
  [
    'Route', 
    'A web address the app answers: on the screens it\'s a page, on the server it\'s a kind of request.', 
    'route', 
    'routes', 
    'routing', 
    'App Router'
  ],
  [
    'Request', 
    'A message asking the server to do or fetch something; the server sends back a response with the result.', 
    'request', 
    'requests', 
    'response', 
    'responses'
  ],
  ['JSON', 'A simple text format programs use to send data to each other, like a labelled list.', 'JSON'],
  [
    'REST', 
    'A common style for building APIs, where each web address stands for a kind of thing (orders, products).', 
    '=REST', 
    '=RESTful'
  ],
  [
    'HTTP method', 
    'The kind of request: GET reads something, POST creates, PUT or PATCH changes, DELETE removes.', 
    'HTTP method', 
    'HTTP methods', 
    '=GET', 
    '=POST', 
    '=PUT', 
    '=PATCH', 
    '=DELETE'
  ],
  ['HTTP', 'The language browsers and servers use to talk over the web; HTTPS is the encrypted version.', 'HTTP', 'HTTPS'],
  [
    'CDN', 
    'A network of servers around the world that delivers images and files quickly from somewhere near the visitor.', 
    'CDN', 
    'CDNs'
  ],
  [
    'Storage bucket', 
    'Cloud file storage for things like product images, uploads and exports.', 
    'storage bucket', 
    'bucket', 
    'buckets', 
    'S3', 
    'GCS', 
    'Cloud Storage'
  ],
  [
    'Pub/Sub', 
    'Google\'s message service: one part of the app posts an event and others pick it up to handle in the background.', 
    'Pub/Sub', 
    'PubSub'
  ],
  [
    'MCP', 
    'A standard way to connect AI assistants (like Claude or ChatGPT) to an app so they can look things up in it.', 
    'MCP', 
    'MCP server', 
    'Model Context Protocol'
  ],
  ['Next.js', 'A popular toolkit for building websites and web apps with React.', 'Next.js', 'NextJS'],
  ['React', 'A popular library for building interactive screens out of reusable pieces.', '=React'],
  ['Flask', 'A Python toolkit for building web servers.', 'Flask'],
  [
    'SQLAlchemy', 
    'A Python toolkit that lets the code read and save database records without writing raw database commands.', 
    'SQLAlchemy'
  ],
  [
    'Postgres', 
    'A widely used database; RDS and Cloud SQL are Amazon\'s and Google\'s hosted versions of it.', 
    'Postgres', 
    'PostgreSQL', 
    'RDS', 
    'Cloud SQL'
  ],
  [
    'Docker', 
    'A way to package an app with everything it needs so it runs the same on any computer or cloud.', 
    'Docker', 
    'container', 
    'containers'
  ],
  [
    'Cloud Run', 
    'Google\'s service for running an app\'s servers and background jobs in the cloud without managing machines.', 
    'Cloud Run'
  ],
  ['Middleware', 'A check every request passes through on its way in, such as "is this person signed in?".', 'middleware'],
  [
    'Blueprint', 
    'In Flask, a group of related requests bundled together, like all the order requests.', 
    'blueprint', 
    'blueprints'
  ],
  [
    'Tests', 
    'Automatic checks that the code still does what it should, run before changes go live.', 
    'test suite', 
    'unit test', 
    'unit tests', 
    'pytest', 
    'Vitest'
  ],
  ['Script', 'A small program run by hand for a one-off job, like fixing or importing data.', 'script', 'scripts'],
  [
    'OAuth', 
    'The standard behind "Sign in with…" buttons: it lets one app use another on your behalf without sharing your password.', 
    'OAuth'
  ],
];
const exact = new Map<string, number>(), 
  loose = new Map<string, number>(), 
  alts: string[] = [];
TERMS.forEach(([name, text, ...aliases], i) => {
  for (let a of aliases) {
    const strict = a.startsWith('=');
    if (strict) 
      a = a.slice(1);
    (strict ? exact : loose).set(strict ? a : a.toLowerCase(), i);
    alts.push(a);
  }
});
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
alts.sort((a, b) => b.length - a.length);
const RE = new RegExp(`(?<![\\w./-])(?:${alts.map(esc).join('|')})(?![\\w/]|-\\w|\\.\\w)`, 'gi');
const termOf = (m: string) => exact.get(m) ?? loose.get(m.toLowerCase()) ?? -1;


const TARGETS = '.pd, .rd, .callout';
const SKIP = 'a[href], button, code, pre, kbd, samp, input, textarea, select, [contenteditable], .tag, .rp, .pp, .method, .kbd, .sc-term, [data-noglossary]';
const CLICKABLE = 'a, [data-go], [data-sel], [data-flow], [data-open], [role="button"]';
export function mountGlossary(root: HTMLElement, panel: HTMLElement, context: HTMLElement) {
  const controller = new AbortController(),
    options = { signal: controller.signal };
  let technical = false,
    current: HTMLElement | null = null,
    showT: ReturnType<typeof setTimeout> | undefined,
    hideT: ReturnType<typeof setTimeout> | undefined;
  const pop = document.createElement('div');
  pop.id = 'sc-gloss';
  pop.className = 'glass';
  pop.setAttribute('role', 'tooltip');
  root.append(pop);
  function hide(now = false) {
    clearTimeout(showT);
    clearTimeout(hideT);
    const go = () => {
      pop.classList.remove('on');
      current?.classList.remove('on');
      current?.removeAttribute('aria-describedby');
      current = null;
    };
    if (now)
      go();
    else 
      hideT = setTimeout(go, 90);
  }
  function show(el: HTMLElement) {
    clearTimeout(hideT);
    if (current === el)
      return;
    const term = TERMS[Number(el.dataset.term)];
    if (!term)
      return;
    current?.classList.remove('on');
    current?.removeAttribute('aria-describedby');
    current = el;
    el.classList.add('on');
    el.setAttribute('aria-describedby', 'sc-gloss');
    pop.innerHTML = '<b>' + h(term[0]) + '</b>' + h(term[1]);
    const r = el.getClientRects()[0] || el.getBoundingClientRect(),
      pw = pop.offsetWidth,
      ph = pop.offsetHeight,
      gap = 8;
    pop.style.left = Math.round(Math.max(12, Math.min(r.left, innerWidth - pw - 12))) + 'px';
    pop.style.top = Math.round(r.bottom + gap + ph <= innerHeight - 12 ? r.bottom + gap : Math.max(12, r.top - gap - ph)) + 'px';
    pop.classList.add('on');
  }
  function strip(scope: HTMLElement) {
    for (const s of scope.querySelectorAll('.sc-term'))
      s.replaceWith(...s.childNodes);
    scope.normalize();
  }
  function annotate(scope: HTMLElement, targets: NodeListOf<Element>) {
    if (technical)
      return;
    const used = new Set([...scope.querySelectorAll<HTMLElement>('.sc-term')].map(s => Number(s.dataset.term)));
    const skipped = (from: Element | null, stop: Element) => {
      for (let p = from; p && p !== stop; p = p.parentElement)
        if (p.matches(SKIP) || (p instanceof HTMLElement && /mono|monospace/i.test(p.style.fontFamily)))
          return true;
      return false;
    };
    for (const el of targets) {
      if (skipped(el, scope))
        continue;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
        acceptNode: t => !t.nodeValue?.trim() || skipped(t.parentElement, el) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
      });
      const texts: Text[] = [];
      while (walker.nextNode())
        texts.push(walker.currentNode as Text);
      for (const text of texts) {
        let node: Text = text;
        while (node) {
          RE.lastIndex = 0;
          let m: RegExpExecArray | null,
            hit: {
              m: RegExpExecArray;
              i: number
            } | null = null;
          while ((m = RE.exec(node.nodeValue ?? ''))) {
            const i = termOf(m[0]);
            if (i >= 0 && !used.has(i)) {
              hit = { m, i };
              break;
            }
          }
          if (!hit)
            break;
          used.add(hit.i);
          const word = node.splitText(hit.m.index),
            rest = word.splitText(hit.m[0].length),
            span = document.createElement('span');
          span.className = 'sc-term';
          span.dataset.term = String(hit.i);
          if (!word.parentElement?.closest(CLICKABLE))
            span.tabIndex = 0;
          word.replaceWith(span);
          span.append(word);
          node = rest;
        }
      }
    }
  }
  const refresh = () => {
    hide(true);
    strip(panel);
    strip(context);
    annotate(panel, panel.querySelectorAll(TARGETS));
    annotate(context, context.querySelectorAll('p, .callout'));
  };
  const termAt = (ev: Event) => ev.target instanceof Element ? ev.target.closest<HTMLElement>('.sc-term') : null;
  root.addEventListener('mouseover', ev => {
    const t = termAt(ev);
    if (t) {
      clearTimeout(showT);
      showT = setTimeout(() => show(t), current ? 0 : 140);
    }
  }, options);
  root.addEventListener('mouseout', ev => {
    const t = termAt(ev);
    if (t && (!(ev.relatedTarget instanceof Node) || !t.contains(ev.relatedTarget)))
      hide();
  }, options);
  root.addEventListener('focusin', ev => {
    const t = termAt(ev);
    if (t)
      show(t);
  }, options);
  root.addEventListener('focusout', ev => {
    if (termAt(ev))
      hide();
  }, options);
  window.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && current)
      hide(true);
  }, options);
  window.addEventListener('scroll', () => {
    if (current)
      hide(true);
  }, { ...options, capture: true });
  window.addEventListener('resize', () => {
    if (current)
      hide(true);
  }, options);
  return {
    refresh,
    setTechnical(on: boolean) {
      technical = on;
      refresh();
    },
    dispose() {
      controller.abort();
      hide(true);
      strip(panel);
      strip(context);
      pop.remove();
    }
  };
}
