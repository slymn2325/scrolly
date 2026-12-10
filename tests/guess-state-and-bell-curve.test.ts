import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { GuessDistributionPayload } from '../components/GuessBellCurve.tsx';
import type { GuessChallenge } from '../types/fact.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const loaderSource = `
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = ${JSON.stringify(root)};
const requireFromRoot = createRequire(path.join(root, 'package.json'));
const ts = requireFromRoot('typescript');

function tryResolveTsFile(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'react') {
    return { url: 'virtual:test-react', shortCircuit: true };
  }
  if (specifier === 'react/jsx-runtime' || specifier === 'react/jsx-dev-runtime') {
    return { url: 'virtual:test-jsx-runtime', shortCircuit: true };
  }
  if (specifier === 'framer-motion') {
    return { url: 'virtual:test-framer-motion', shortCircuit: true };
  }
  if (specifier === 'lucide-react') {
    return { url: 'virtual:test-lucide-react', shortCircuit: true };
  }
  if (specifier.startsWith('@/')) {
    const target = path.resolve(root, specifier.slice(2));
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = path.dirname(new URL(context.parentURL).pathname.replace(/^\\/([A-Za-z]:)/, '$1'));
    const target = path.resolve(parentDir, specifier);
    const resolved = tryResolveTsFile(target);
    if (resolved) return { url: resolved, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === 'virtual:test-react') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        const getRuntime = () => globalThis.__TEST_REACT_RUNTIME__;
        export const useState = (init) => getRuntime().useState(init);
        export const useEffect = (effect, deps) => getRuntime().useEffect(effect, deps);
        export const useMemo = (factory, deps) => getRuntime().useMemo(factory, deps);
        export const useRef = (init) => getRuntime().useRef(init);
        export const useId = () => getRuntime().useId();
        export const Fragment = Symbol.for('test.fragment');
        export default { useState, useEffect, useMemo, useRef, useId, Fragment };
      \`,
    };
  }
  if (url === 'virtual:test-jsx-runtime') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        export const Fragment = Symbol.for('test.fragment');
        export function jsx(type, props, key) {
          return { $$typeof: 'test-el', type, props: props ?? {}, key };
        }
        export const jsxs = jsx;
        export const jsxDEV = jsx;
      \`,
    };
  }
  if (url === 'virtual:test-framer-motion') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        export const useReducedMotion = () => true;
        export const motion = new Proxy({}, {
          get(_target, tag) {
            return (props) => ({ $$typeof: 'test-el', type: String(tag), props: props ?? {} });
          }
        });
      \`,
    };
  }
  if (url === 'virtual:test-lucide-react') {
    return {
      format: 'module',
      shortCircuit: true,
      source: \`
        const icon = (name) => (props) => ({ $$typeof: 'test-el', type: 'svg', props: { ...props, 'data-icon': name } });
        export const CheckCircle2 = icon('CheckCircle2');
        export const HelpCircle = icon('HelpCircle');
        export const RotateCw = icon('RotateCw');
        export const Sparkles = icon('Sparkles');
        export const Target = icon('Target');
        export const Users = icon('Users');
      \`,
    };
  }
  if (url.endsWith('.json') && url.startsWith('file:')) {
    const filePath = new URL(url).pathname.replace(/^\\/([A-Za-z]:)/, '$1');
    return {
      format: 'module',
      shortCircuit: true,
      source: 'export default ' + fs.readFileSync(filePath, 'utf8') + ';',
    };
  }
  if ((url.endsWith('.ts') || url.endsWith('.tsx')) && url.startsWith('file:')) {
    const filePath = new URL(url).pathname.replace(/^\\/([A-Za-z]:)/, '$1');
    const raw = fs.readFileSync(filePath, 'utf8');
    const transpiled = ts.transpileModule(raw, {
      fileName: filePath,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    return {
      format: 'module',
      shortCircuit: true,
      source: transpiled.outputText,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript,${encodeURIComponent(loaderSource)}`);

type TestProps = Record<string, unknown> & {
  children?: unknown;
  'data-testid'?: string;
  onClick?: (event: { stopPropagation: () => void }) => void;
};
type TestComponentFn = (props: TestProps) => unknown;

interface TestElement {
  $$typeof: 'test-el';
  type: string | symbol | TestComponentFn;
  props: TestProps;
  key?: unknown;
}

const testGlobal = globalThis as unknown as Omit<typeof globalThis, 'window'> & {
  __TEST_REACT_RUNTIME__?: MiniReactRenderer;
  window?: unknown;
};

interface EffectEntry {
  deps?: unknown[];
  cleanup?: (() => void) | void;
  pending?: () => (() => void) | void;
}

interface ComponentInstance {
  key: string;
  fn: TestComponentFn;
  states: unknown[];
  refs: Array<{ current: unknown }>;
  memos: Array<{ value: unknown; deps?: unknown[] }>;
  effects: EffectEntry[];
  id: string;
}

function depsChanged(prev?: unknown[], next?: unknown[]): boolean {
  if (!prev || !next) return true;
  if (prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i += 1) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

class MiniReactRenderer {
  private instances = new Map<string, ComponentInstance>();
  private activeInstance: ComponentInstance | null = null;
  private stateIdx = 0;
  private refIdx = 0;
  private memoIdx = 0;
  private effectIdx = 0;
  private idCounter = 0;
  private dirty = false;
  private rootFn: TestComponentFn;
  private rootProps: TestProps;
  public tree: unknown = null;

  constructor(rootFn: TestComponentFn, initialProps: TestProps) {
    this.rootFn = rootFn;
    this.rootProps = initialProps;
    testGlobal.__TEST_REACT_RUNTIME__ = this;
  }

  useState<T>(init: T | (() => T)): [T, (next: T | ((prev: T) => T)) => void] {
    const inst = this.activeInstance!;
    const idx = this.stateIdx++;
    if (!(idx in inst.states)) {
      inst.states[idx] = typeof init === 'function' ? (init as () => T)() : init;
    }
    const setState = (next: T | ((prev: T) => T)) => {
      const prev = inst.states[idx] as T;
      const value = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      if (!Object.is(prev, value)) {
        inst.states[idx] = value;
        this.dirty = true;
      }
    };
    return [inst.states[idx] as T, setState];
  }

  useRef<T>(init: T): { current: T } {
    const inst = this.activeInstance!;
    const idx = this.refIdx++;
    if (!(idx in inst.refs)) {
      inst.refs[idx] = { current: init };
    }
    return inst.refs[idx] as { current: T };
  }

  useMemo<T>(factory: () => T, deps?: unknown[]): T {
    const inst = this.activeInstance!;
    const idx = this.memoIdx++;
    const existing = inst.memos[idx];
    if (!existing || depsChanged(existing.deps, deps)) {
      const value = factory();
      inst.memos[idx] = { value, deps };
      return value;
    }
    return existing.value as T;
  }

  useEffect(effect: () => (() => void) | void, deps?: unknown[]): void {
    const inst = this.activeInstance!;
    const idx = this.effectIdx++;
    const existing = inst.effects[idx];
    if (!existing) {
      inst.effects[idx] = { deps, pending: effect };
    } else if (depsChanged(existing.deps, deps)) {
      existing.deps = deps;
      existing.pending = effect;
    }
  }

  useId(): string {
    return this.activeInstance!.id;
  }

  private renderNode(node: unknown, pathKey: string, mountedKeys: Set<string>): unknown {
    if (
      node == null ||
      typeof node === 'boolean' ||
      typeof node === 'string' ||
      typeof node === 'number'
    ) {
      return node;
    }
    if (Array.isArray(node)) {
      return node.map((child, idx) => this.renderNode(child, `${pathKey}[${idx}]`, mountedKeys));
    }
    if (typeof node === 'object' && (node as { $$typeof?: unknown }).$$typeof === 'test-el') {
      const el = node as TestElement;
      if (typeof el.type === 'function') {
        const compKey = `${pathKey}:${el.type.name || 'anon'}:${String(el.key ?? '')}`;
        mountedKeys.add(compKey);
        let inst = this.instances.get(compKey);
        if (!inst || inst.fn !== el.type) {
          if (inst) this.cleanupInstance(inst);
          inst = {
            key: compKey,
            fn: el.type,
            states: [],
            refs: [],
            memos: [],
            effects: [],
            id: `id-${++this.idCounter}`,
          };
          this.instances.set(compKey, inst);
        }
        const prevActive = this.activeInstance;
        const prevStateIdx = this.stateIdx;
        const prevRefIdx = this.refIdx;
        const prevMemoIdx = this.memoIdx;
        const prevEffectIdx = this.effectIdx;

        this.activeInstance = inst;
        this.stateIdx = 0;
        this.refIdx = 0;
        this.memoIdx = 0;
        this.effectIdx = 0;

        const rendered = el.type(el.props);

        this.activeInstance = prevActive;
        this.stateIdx = prevStateIdx;
        this.refIdx = prevRefIdx;
        this.memoIdx = prevMemoIdx;
        this.effectIdx = prevEffectIdx;

        return this.renderNode(rendered, compKey, mountedKeys);
      }

      const nextChildren =
        el.props && 'children' in el.props
          ? this.renderNode(el.props.children, `${pathKey}/${String(el.type)}`, mountedKeys)
          : undefined;
      return {
        ...el,
        props: {
          ...el.props,
          ...(nextChildren !== undefined ? { children: nextChildren } : {}),
        },
      };
    }
    return node;
  }

  private cleanupInstance(inst: ComponentInstance): void {
    for (const effect of inst.effects) {
      if (typeof effect.cleanup === 'function') {
        effect.cleanup();
        effect.cleanup = undefined;
      }
    }
  }

  render(nextProps?: TestProps): void {
    if (nextProps) this.rootProps = nextProps;
    let passes = 0;
    do {
      this.dirty = false;
      const mountedKeys = new Set<string>();
      this.tree = this.renderNode(
        { $$typeof: 'test-el', type: this.rootFn, props: this.rootProps },
        'root',
        mountedKeys
      );

      for (const [key, inst] of Array.from(this.instances.entries())) {
        if (!mountedKeys.has(key)) {
          this.cleanupInstance(inst);
          this.instances.delete(key);
        }
      }

      for (const inst of this.instances.values()) {
        for (const effect of inst.effects) {
          if (effect.pending) {
            if (typeof effect.cleanup === 'function') {
              effect.cleanup();
            }
            const fn = effect.pending;
            effect.pending = undefined;
            effect.cleanup = fn();
          }
        }
      }
      passes += 1;
      if (passes > 25) throw new Error('Exceeded max render passes');
    } while (this.dirty);
  }

  async flushAsync(): Promise<void> {
    for (let i = 0; i < 6; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (this.dirty) {
        this.render();
      }
    }
  }

  unmount(): void {
    for (const inst of this.instances.values()) {
      this.cleanupInstance(inst);
    }
    this.instances.clear();
    this.tree = null;
  }
}

function findByTestId(node: unknown, testId: string): TestElement | null {
  if (node == null || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findByTestId(item, testId);
      if (found) return found;
    }
    return null;
  }
  const el = node as Partial<TestElement>;
  if (el.props?.['data-testid'] === testId) return el as TestElement;
  if (el.props?.children !== undefined) {
    return findByTestId(el.props.children, testId);
  }
  return null;
}

function collectText(node: unknown): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join('');
  if (typeof node === 'object' && (node as Partial<TestElement>).props?.children !== undefined) {
    return collectText((node as Partial<TestElement>).props?.children);
  }
  return '';
}

const SLIDER_CHALLENGE: GuessChallenge = {
  type: 'slider',
  prompt: 'How many moons does Saturn have?',
  min: 0,
  max: 200,
  step: 1,
  correctValue: 146,
  unit: '',
};

function makeDistributionPayload(slug: string, userGuess: number): GuessDistributionPayload {
  return {
    ok: true,
    slug,
    source: 'memory',
    min: 0,
    max: 200,
    correctValue: 146,
    buckets: [
      { bucketIndex: 0, bucketMin: 0, bucketMax: 50, count: 4 },
      { bucketIndex: 1, bucketMin: 50, bucketMax: 100, count: 12 },
      { bucketIndex: 2, bucketMin: 100, bucketMax: 150, count: 25 },
      { bucketIndex: 3, bucketMin: 150, bucketMax: 200, count: 9 },
    ],
    totalGuesses: 50,
    median: 120,
    percentileBetterThan: userGuess === 100 ? 74 : 81,
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('slider lock fires a single POST with no concurrent GET and keeps user pin after parent state sync', async () => {
  const { default: GuessWidget } = await import('../components/GuessWidget.tsx');

  const fetchCalls: Array<{ url: string; method: string; signal?: AbortSignal }> = [];
  const deferredPost = createDeferred<Response>();
  const originalWindow = testGlobal.window;
  const originalFetch = globalThis.fetch;

  testGlobal.window = {};
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    fetchCalls.push({ url, method, signal: init?.signal ?? undefined });
    if (method === 'POST') return deferredPost.promise;
    return Promise.resolve(
      new Response(JSON.stringify(makeDistributionPayload('fact-saturn', 100)), { status: 200 })
    );
  }) as typeof fetch;

  try {
    let savedGuessResult: {
      tier: 'spotOn' | 'close' | 'participated';
      earnedXp: number;
      accuracyPct: number;
      userGuess?: number;
    } | null = null;

    const renderer = new MiniReactRenderer(GuessWidget as unknown as TestComponentFn, {
      factId: 'fact-saturn',
      challenge: SLIDER_CHALLENGE,
      lang: 'en',
      uiLang: 'en',
      initialAnsweredState: savedGuessResult,
      onGuessAnswered: (
        xpAwarded: number,
        _accurate: boolean,
        details: { accuracyPct: number; userGuess: number | string }
      ) => {
        savedGuessResult = {
          tier: xpAwarded >= 20 ? 'spotOn' : xpAwarded >= 15 ? 'close' : 'participated',
          earnedXp: xpAwarded,
          accuracyPct: details.accuracyPct,
          ...(typeof details.userGuess === 'number' && Number.isFinite(details.userGuess)
            ? { userGuess: details.userGuess }
            : {}),
        };
      },
      onRequestFlip: () => {},
      onButtonPop: () => {},
    });

    renderer.render();

    const submitBtn = findByTestId(renderer.tree, 'guess-submit-btn');
    assert.ok(submitBtn, 'expected guess-submit-btn before submitting');

    // Lock the guess while POST is still in flight
    submitBtn.props.onClick?.({ stopPropagation: () => {} });
    renderer.render({
      factId: 'fact-saturn',
      challenge: SLIDER_CHALLENGE,
      lang: 'en',
      uiLang: 'en',
      initialAnsweredState: savedGuessResult,
      onGuessAnswered: () => {},
      onRequestFlip: () => {},
      onButtonPop: () => {},
    });

    assert.equal(fetchCalls.length, 1, 'only one request should fire while POST is in flight');
    assert.equal(fetchCalls[0].method, 'POST');
    assert.equal(
      fetchCalls.filter((call) => call.method === 'GET').length,
      0,
      'no concurrent GET should fire while POST is in flight'
    );
    assert.ok(
      findByTestId(renderer.tree, 'guess-bell-user-pin'),
      'user pin visible while POST is in flight'
    );
    assert.ok(
      findByTestId(renderer.tree, 'guess-bell-percentile'),
      'percentile badge visible while POST is in flight'
    );

    // Resolve POST with updated distribution
    deferredPost.resolve(
      new Response(JSON.stringify(makeDistributionPayload('fact-saturn', 100)), { status: 200 })
    );
    await renderer.flushAsync();

    assert.equal(fetchCalls.length, 1, 'no GET should fire after POST resolves with distribution');
    const bellCurve = findByTestId(renderer.tree, 'guess-bell-curve');
    assert.ok(bellCurve, 'bell curve rendered');
    assert.match(collectText(bellCurve), /50 guesses/, 'bell curve uses POST distribution payload');
    assert.match(collectText(bellCurve), /74%/, 'bell curve uses POST percentile');
    assert.match(collectText(bellCurve), /Your guess/, 'legend shows Your guess');

    // Simulate parent updating initialAnsweredState WITHOUT userGuess for the same factId (e.g. DailyGuessCard)
    renderer.render({
      factId: 'fact-saturn',
      challenge: SLIDER_CHALLENGE,
      lang: 'en',
      uiLang: 'en',
      initialAnsweredState: { tier: 'participated', earnedXp: 10, accuracyPct: 77 },
      onGuessAnswered: () => {},
      onRequestFlip: () => {},
      onButtonPop: () => {},
    });

    assert.ok(
      findByTestId(renderer.tree, 'guess-bell-user-pin'),
      'same-fact initialAnsweredState without userGuess must not clear submittedGuessValue'
    );
    assert.match(
      collectText(findByTestId(renderer.tree, 'guess-bell-curve')),
      /50 guesses/,
      'same-fact initialAnsweredState update must not wipe distribution'
    );

    renderer.unmount();
  } finally {
    testGlobal.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

test('drawer collapse and reopen restores userGuess, guess-bell-user-pin, and guess-bell-percentile', async () => {
  const { default: GuessWidget } = await import('../components/GuessWidget.tsx');

  const originalWindow = testGlobal.window;
  const originalFetch = globalThis.fetch;
  testGlobal.window = {};
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(makeDistributionPayload('fact-drawer', 100)), {
      status: 200,
    })) as typeof fetch;

  try {
    let savedGuessResult: {
      tier: 'spotOn' | 'close' | 'participated';
      earnedXp: number;
      accuracyPct: number;
      userGuess?: number;
    } | null = null;

    // 1. Open drawer and submit guess
    const firstMount = new MiniReactRenderer(GuessWidget as unknown as TestComponentFn, {
      factId: 'fact-drawer',
      challenge: SLIDER_CHALLENGE,
      lang: 'en',
      uiLang: 'en',
      initialAnsweredState: savedGuessResult,
      onGuessAnswered: (
        xpAwarded: number,
        _accurate: boolean,
        details: { accuracyPct: number; userGuess: number | string }
      ) => {
        savedGuessResult = {
          tier: xpAwarded >= 20 ? 'spotOn' : xpAwarded >= 15 ? 'close' : 'participated',
          earnedXp: xpAwarded,
          accuracyPct: details.accuracyPct,
          ...(typeof details.userGuess === 'number' && Number.isFinite(details.userGuess)
            ? { userGuess: details.userGuess }
            : {}),
        };
      },
      onRequestFlip: () => {},
      onButtonPop: () => {},
    });

    firstMount.render();
    const submitBtn = findByTestId(firstMount.tree, 'guess-submit-btn');
    assert.ok(submitBtn);
    submitBtn.props.onClick?.({ stopPropagation: () => {} });
    await firstMount.flushAsync();

    const captured = savedGuessResult as {
      tier: 'spotOn' | 'close' | 'participated';
      earnedXp: number;
      accuracyPct: number;
      userGuess?: number;
    } | null;
    assert.equal(captured?.userGuess, 100, 'savedGuessResult preserves numeric userGuess');

    // 2. Collapse drawer (unmount GuessWidget)
    firstMount.unmount();

    // 3. Reopen drawer (remount GuessWidget with savedGuessResult)
    const secondMount = new MiniReactRenderer(GuessWidget as unknown as TestComponentFn, {
      factId: 'fact-drawer',
      challenge: SLIDER_CHALLENGE,
      lang: 'en',
      uiLang: 'en',
      initialAnsweredState: savedGuessResult,
      onGuessAnswered: () => {},
      onRequestFlip: () => {},
      onButtonPop: () => {},
    });

    secondMount.render();
    await secondMount.flushAsync();

    assert.ok(
      findByTestId(secondMount.tree, 'guess-bell-user-pin'),
      'guess-bell-user-pin must remain visible after drawer reopen'
    );
    assert.ok(
      findByTestId(secondMount.tree, 'guess-bell-percentile'),
      'guess-bell-percentile must remain visible after drawer reopen'
    );
    assert.match(
      collectText(findByTestId(secondMount.tree, 'guess-bell-curve')),
      /Your guess/,
      'Your guess legend item must remain visible after drawer reopen'
    );

    secondMount.unmount();
  } finally {
    testGlobal.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

test('POST failure cleanly clears posting state and falls back to deterministic distribution', async () => {
  const { default: GuessWidget } = await import('../components/GuessWidget.tsx');

  const fetchCalls: Array<{ method: string }> = [];
  const originalWindow = testGlobal.window;
  const originalFetch = globalThis.fetch;
  testGlobal.window = {};
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    fetchCalls.push({ method });
    return Promise.reject(new Error('offline'));
  }) as typeof fetch;

  try {
    const renderer = new MiniReactRenderer(GuessWidget as unknown as TestComponentFn, {
      factId: 'fact-offline',
      challenge: SLIDER_CHALLENGE,
      lang: 'en',
      uiLang: 'en',
      initialAnsweredState: null,
      onGuessAnswered: () => {},
      onRequestFlip: () => {},
      onButtonPop: () => {},
    });

    renderer.render();
    const submitBtn = findByTestId(renderer.tree, 'guess-submit-btn');
    assert.ok(submitBtn);
    submitBtn.props.onClick?.({ stopPropagation: () => {} });
    renderer.render();

    assert.equal(fetchCalls[0]?.method, 'POST');
    await renderer.flushAsync();

    const bellCurve = findByTestId(renderer.tree, 'guess-bell-curve');
    assert.ok(bellCurve, 'bell curve renders fallback offline');
    assert.ok(
      findByTestId(renderer.tree, 'guess-bell-user-pin'),
      'user pin renders on fallback curve'
    );
    assert.ok(
      findByTestId(renderer.tree, 'guess-bell-percentile'),
      'percentile badge renders on fallback curve'
    );

    renderer.unmount();
  } finally {
    testGlobal.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

test('switching factId aborts in-flight POST so stale distribution cannot update the next fact', async () => {
  const { default: GuessWidget } = await import('../components/GuessWidget.tsx');

  const signals: AbortSignal[] = [];
  const deferredPost = createDeferred<Response>();
  const originalWindow = testGlobal.window;
  const originalFetch = globalThis.fetch;
  testGlobal.window = {};
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.signal) signals.push(init.signal);
    return deferredPost.promise;
  }) as typeof fetch;

  try {
    const renderer = new MiniReactRenderer(GuessWidget as unknown as TestComponentFn, {
      factId: 'fact-a',
      challenge: SLIDER_CHALLENGE,
      lang: 'en',
      uiLang: 'en',
      initialAnsweredState: null,
      onGuessAnswered: () => {},
      onRequestFlip: () => {},
      onButtonPop: () => {},
    });

    renderer.render();
    findByTestId(renderer.tree, 'guess-submit-btn')?.props.onClick?.({ stopPropagation: () => {} });
    renderer.render();

    assert.equal(signals.length, 1);
    assert.equal(signals[0].aborted, false);

    // Swipe to fact-b before fact-a POST resolves
    renderer.render({
      factId: 'fact-b',
      challenge: SLIDER_CHALLENGE,
      lang: 'en',
      uiLang: 'en',
      initialAnsweredState: null,
      onGuessAnswered: () => {},
      onRequestFlip: () => {},
      onButtonPop: () => {},
    });

    assert.equal(signals[0].aborted, true, 'in-flight POST must be aborted when factId changes');

    // Even if the deferred resolves afterwards, fact-b stays unsubmitted
    deferredPost.resolve(
      new Response(JSON.stringify(makeDistributionPayload('fact-a', 100)), { status: 200 })
    );
    await renderer.flushAsync();

    assert.ok(findByTestId(renderer.tree, 'guess-submit-btn'), 'fact-b remains unsubmitted');
    renderer.unmount();
  } finally {
    testGlobal.window = originalWindow;
    globalThis.fetch = originalFetch;
  }
});

test('TikTokFactSlide persists finite numeric userGuess in savedGuessResult', () => {
  const source = fs.readFileSync(path.join(root, 'components/TikTokFactSlide.tsx'), 'utf8');
  assert.match(
    source,
    /userGuess\?:\s*number;/,
    'savedGuessResult type includes optional userGuess'
  );
  assert.match(
    source,
    /typeof details\.userGuess === 'number'\s*&&\s*Number\.isFinite\(details\.userGuess\)/,
    'onGuessAnswered guards savedGuessResult.userGuess to finite numbers'
  );
});
