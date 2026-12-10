/**
 * Motion that outlives a re-render. The pages are drawn anew from the data, so an element cannot move by itself
 * from its old state to its new one: here the old state is noted before and given to the new element.
 * The looks are in styles/motion.css; "reduce motion" of the device switches all of it off.
 */
const PRESSED = '[aria-pressed="true"], [aria-checked="true"], [aria-selected="true"]';

/** Plays the entrance of `element`'s content; `direction` -1 or 1 says from which side it comes. */
export function enter(element, direction = 0) {
  element.classList.remove('is-entering');
  void element.offsetWidth; // so that the animation starts again
  element.style.setProperty('--enter-x', direction * 1.25 + 'rem');
  element.classList.add('is-entering');
  element.enteredAt = performance.now();
}

/** A change is often drawn twice (at once, and again when it is saved): a movement this young is simply started over. */
const JUST_BEGUN = 300;
const justBegun = (since) => since !== undefined && performance.now() - since < JUST_BEGUN;

/** Call when the same view is drawn again: a finished entrance must not play a second time. */
export function settle(element) {
  if (!justBegun(element.enteredAt)) element.classList.remove('is-entering');
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A browser starts no transition inside a bar it has only just made, so a progress bar is filled frame by frame. */
function fill(bar, from, to) {
  if (reduced()) return;
  let start;
  const step = (time) => {
    const part = Math.min(1, (time - (start ??= time)) / 400);
    bar.value = from + (to - from) * (1 - (1 - part) ** 3);
    if (part < 1 && bar.isConnected) requestAnimationFrame(step);
  };
  bar.value = from;
  requestAnimationFrame(step);
}

/** Moves an element whose style or attribute has a transition: the old state is laid out once, then the new one set. */
const shift = (write) => (bar, from, to) => {
  write(bar, from);
  bar.getBoundingClientRect();
  write(bar, to);
};

/** Bars that fill: how to read what they show, how to move them there, and their empty state. */
const BARS = [
  { selector: 'progress', read: (bar) => bar.value, move: fill, empty: 0 },
  { selector: '.ring-value', read: (bar) => bar.getAttribute('stroke-dasharray'), move: shift((bar, value) => bar.setAttribute('stroke-dasharray', value)), empty: '0 100' },
  { selector: '.compare-fill', read: (bar) => bar.style.width, move: shift((bar, value) => { bar.style.width = value; }), empty: '0%' }
];

/** Every bar below `root` with a name that finds it again after a re-render. */
function barsOf(root) {
  const seen = new Map();
  return BARS.flatMap((kind) => [...root.querySelectorAll(kind.selector)].map((bar) => {
    const name = [kind.selector, bar.closest('[data-id]')?.dataset.id, bar.getAttribute('aria-label'), bar.closest('[id]')?.id].join('|');
    seen.set(name, (seen.get(name) ?? 0) + 1);
    return { bar, kind, name: name + '|' + seen.get(name) };
  }));
}

/**
 * Call before drawing `root` anew; the returned function lets the new bars move from where the old ones stood,
 * or, on a page that was just opened (`opened`), fill up from nothing.
 */
export function keepBars(root) {
  const before = new Map(barsOf(root).map(({ bar, kind, name }) => [name, justBegun(bar.moving?.since) ? bar.moving : { from: kind.read(bar), since: performance.now() }]));
  return (opened) => {
    for (const { bar, kind, name } of barsOf(root)) {
      const now = kind.read(bar);
      const old = opened ? { from: kind.empty, since: performance.now() } : before.get(name);
      if (old === undefined || old.from === now) continue;
      bar.moving = old;
      kind.move(bar, old.from, now);
    }
  };
}

/** Runs `find` in the next frames until it returns true: a click is followed by drawing, sometimes a bit later. */
function whenDrawn(find, frames = 12) {
  requestAnimationFrame(() => { if (!find() && frames > 1) whenDrawn(find, frames - 1); });
}

const once = (element, className) => {
  element.classList.add(className);
  element.addEventListener('animationend', () => element.classList.remove(className), { once: true });
};

/** The chosen mark of a switch slides from the old choice to the new one. */
function glide(bar) {
  const from = bar.querySelector(PRESSED)?.getBoundingClientRect();
  if (!from) return;
  // A switch is known by its label; the one drawn anew has the same.
  const name = bar.getAttribute('aria-label');
  const find = () => bar.isConnected ? bar : [...document.querySelectorAll('.segmented')].find((other) => other.getAttribute('aria-label') === name);
  whenDrawn(() => {
    const chosen = find()?.querySelector(PRESSED);
    const to = chosen?.getBoundingClientRect();
    if (!to?.width || (Math.abs(to.left - from.left) < 1 && Math.abs(to.top - from.top) < 1)) return false;
    chosen.style.setProperty('--glide-color', getComputedStyle(chosen).backgroundColor);
    chosen.style.setProperty('--glide-x', from.left - to.left + 'px');
    chosen.style.setProperty('--glide-y', from.top - to.top + 'px');
    chosen.style.setProperty('--glide-width', from.width / to.width);
    once(chosen, 'is-gliding');
    return true;
  });
}

/** A tick or mark that was just set gives a short pop. */
function pop(button) {
  // The same button again: the same tag with the same data attributes.
  const selector = button.tagName + Object.keys(button.dataset).filter((key) => key !== 'done')
    .map((key) => `[data-${key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase())}="${CSS.escape(button.dataset[key])}"]`).join('');
  const scope = button.closest('dialog') ?? document.querySelector('main');
  whenDrawn(() => {
    const drawn = scope.querySelector(selector);
    if (drawn?.getAttribute('aria-pressed') !== 'true') return false;
    once(drawn, 'is-popping');
    return true;
  });
}

/** Watches clicks before their handlers draw anything. */
export function setupMotion() {
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('button');
    if (!button) return;
    const bar = button.closest('.segmented');
    if (bar) glide(bar);
    else if (button.getAttribute('aria-pressed') === 'false' && Object.keys(button.dataset).length) pop(button);
  }, true);
}
