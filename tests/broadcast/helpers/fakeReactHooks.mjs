// A minimal hook runtime for node:test (no DOM, no React, no dependency):
// useState / useRef / useEffect for ONE component. Effects run right after
// each render when their deps changed (Object.is), a cleanup runs before the
// effect re-runs and on unmount. setState stores the value only; call
// rerender() to read it back. A test redirects a module's `import ... from
// 'react'` here with node:module registerHooks (afkTrackerReturn.test.mjs).
let current = null;

function slot(init) {
  const inst = current;
  if (!inst) throw new Error('hook called outside renderHook');
  const i = inst.index;
  inst.index += 1;
  if (!(i in inst.slots)) inst.slots[i] = init();
  return inst.slots[i];
}

export function useRef(initial) {
  return slot(() => ({ current: initial }));
}

export function useState(initial) {
  const s = slot(() => ({ value: typeof initial === 'function' ? initial() : initial }));
  const set = (next) => { s.value = typeof next === 'function' ? next(s.value) : next; };
  return [s.value, set];
}

export function useEffect(effect, deps) {
  const inst = current;
  const s = slot(() => ({ effect: true, ran: false, deps: undefined, cleanup: undefined }));
  const changed = !s.ran || !Array.isArray(deps) || !Array.isArray(s.deps)
    || deps.length !== s.deps.length || deps.some((d, k) => !Object.is(d, s.deps[k]));
  if (!changed) return;
  inst.pending.push(() => {
    if (typeof s.cleanup === 'function') s.cleanup();
    s.cleanup = effect();
    s.deps = deps;
    s.ran = true;
  });
}

export function renderHook(hook, props) {
  const inst = { slots: {}, index: 0, pending: [], result: undefined };
  const render = (p) => {
    inst.index = 0;
    inst.pending = [];
    current = inst;
    try { inst.result = hook(p); } finally { current = null; }
    for (const run of inst.pending) run();
    return inst.result;
  };
  render(props);
  return {
    rerender: render,
    get result() { return inst.result; },
    unmount() {
      for (const s of Object.values(inst.slots)) {
        if (s && s.effect && typeof s.cleanup === 'function') { s.cleanup(); s.cleanup = undefined; }
      }
    },
  };
}

export default { useState, useRef, useEffect };
