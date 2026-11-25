/** Original three-state theme toggle and accessibility behavior. */
type Theme = 'auto' | 'light' | 'dark';
const ICON = {
  auto: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  dark: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
};
const NAME = { 
  auto: 'Auto (follows your device)', 
  light: 'Light', 
  dark: 'Dark' 
};
const WORD = { 
  auto: 'Auto', 
  light: 'Light', 
  dark: 'Dark' 
};
const NEXT: Record<Theme, Theme> = { 
  auto: 'light', 
  light: 'dark', 
  dark: 'auto' 
};


export function mountTheme(header: HTMLElement, root: HTMLElement) {
  const KEY = 'workflow-theme',
    mq = matchMedia('(prefers-color-scheme: light)'),
    controller = new AbortController();
  const options = { signal: controller.signal };
  let mem: Theme = 'auto';
  const valid = (v: unknown): v is Theme => v === 'auto' || v === 'light' || v === 'dark';
  const get = (): Theme => {
    try {
      const v = localStorage.getItem(KEY);
      if (valid(v))
        return v;
    } catch { }
    return mem;
  };
  const apply = () => {
    const c = get(),
      v = c === 'auto' ? (mq.matches ? 'light' : 'dark') : c;
    document.documentElement.dataset.theme = v;
    root.dataset.theme = v;
    show();
  };
  const status = document.createElement('span');
  status.className = 'theme-status';
  status.setAttribute('role', 'status');
  root.append(status);
  const btn = document.createElement('button');
  btn.id = 'theme-toggle';
  btn.className = 'btn icon';
  btn.innerHTML = '<svg class="i" viewBox="0 0 24 24"></svg>';
  header.append(btn);
  function show() {
    const c = get();
    btn.querySelector('svg')!.innerHTML = ICON[c];
    const text = 'Theme: ' + NAME[c] + '. Press for ' + WORD[NEXT[c]] + '.';
    btn.title = text;
    btn.setAttribute('aria-label', text);
  }
  btn.addEventListener('click', () => {
    const next = NEXT[get()];
    mem = next;
    try {
      localStorage.setItem(KEY, next);
    } catch { }
    document.documentElement.classList.add('theme-switching');
    apply();
    requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove('theme-switching')));
    status.textContent = 'Theme is now ' + (next === 'auto' ? 'Auto, following your device' : WORD[next]) + '.';
  }, options);
  btn.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' || ev.key === ' ')
      ev.stopPropagation();
  }, options);
  mq.addEventListener('change', apply, options);
  window.addEventListener('storage', ev => {
    if (ev.key === KEY || ev.key === null)
      apply();
  }, options);
  apply();
  return () => {
    controller.abort();
    btn.remove();
    status.remove();
  };
}
