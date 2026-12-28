// The height of the question box as its module opens and closes. React itself draws the box and runs its effects, on a
// stand-in of the few parts of a page they use, where a text inside a `hidden` element has no height, as in a browser.
// The dictation is a stand-in too, since a test has no microphone.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { act, createElement, createRef } from 'react';
import { ModuleCopyContext, moduleCopyOf } from '../../ModuleCopyContext.ts';
import { ModuleLayer } from '../moduleLayer.ts';

// The height of a line of the box, and of its padding, in pixels.
const LINE = 22;
const PADDING = 16;

class PageElement {
  nodeType = 1;
  namespaceURI = 'http://www.w3.org/1999/xhtml';
  ownerDocument: unknown = page;
  parentNode: PageElement | null = null;
  childNodes: PageElement[] = [];
  attributes = new Map<string, string>();
  style: Record<string, string> = { height: '' };
  textContent = '';
  value = '';
  tagName: string;

  constructor(name: string) {
    this.tagName = name.toUpperCase();
  }

  // A textarea starts with the text it holds in the page.
  set defaultValue(text: string) {
    this.textContent = text;
  }

  get undrawn(): boolean {
    return this.attributes.has('hidden') || Boolean(this.parentNode?.undrawn);
  }

  get scrollHeight(): number {
    return this.undrawn ? 0 : this.value.split('\n').length * LINE + PADDING;
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string) {
    this.attributes.delete(name);
  }

  toggleAttribute(name: string, on: boolean) {
    if (on) {
      this.setAttribute(name, '');
    } else {
      this.removeAttribute(name);
    }
  }

  appendChild(child: PageElement) {
    this.insertBefore(child, null);
  }

  insertBefore(child: PageElement, next: PageElement | null) {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.splice(next ? this.childNodes.indexOf(next) : this.childNodes.length, 0, child);
  }

  removeChild(child: PageElement) {
    this.childNodes.splice(this.childNodes.indexOf(child), 1);
    child.parentNode = null;
  }

  addEventListener() {}

  focus() {}
}

const page = {
  nodeType: 9,
  addEventListener: () => undefined,
  createElement: (name: string) => new PageElement(name),
  createElementNS: (_namespace: string, name: string) => new PageElement(name),
};

// What the dictation bar shows, and how the transcript lands in the box.
const dictation = {
  status: 'idle', partial: '', levels: [], seconds: 0, error: null,
  land: undefined as ((text: string) => void) | undefined,
};

Object.assign(globalThis, {
  window: globalThis,
  document: page,
  HTMLIFrameElement: class {},
  matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }),
  IS_REACT_ACT_ENVIRONMENT: true,
  composerTestDictation: dictation,
});

const dictationStandIn = `
export const WAVE_BARS = 1;
export const dictationAvailable = () => false;
export const useDictation = (_, onFinal) => Object.assign(globalThis.composerTestDictation, { land: onFinal });
`;

registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier.endsWith('/useDictation.ts')
      ? { url: `data:text/javascript,${encodeURIComponent(dictationStandIn)}`, shortCircuit: true }
      : nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (!url.endsWith('.tsx')) {
      return nextLoad(url, context);
    }
    const source = readFileSync(fileURLToPath(url), 'utf8');
    const { code } = transformSync(source, { loader: 'tsx', jsx: 'automatic', format: 'esm' });
    return { format: 'module', source: code, shortCircuit: true };
  },
});

const { createRoot } = await import('react-dom/client');
const { Composer } = await import('./Composer.tsx');

const DRAFT = 'A calm book\nfor tonight\nunder 20 euros';
const DRAFT_HEIGHT = `${3 * LINE + PADDING}px`;
const nothing = () => undefined;

// A module with its question box, and the height the box has, which is empty while no text was measured.
function chatModule() {
  const root = createRoot(new PageElement('div') as unknown as Element);
  const fieldRef = createRef<HTMLTextAreaElement>();
  const box = { busy: false, placeholder: 'Ask', onSend: nothing, onStop: nothing, fieldRef };
  const draw = (shown: boolean, draft = '') => act(async () => root.render(
    createElement(ModuleCopyContext.Provider, { value: moduleCopyOf('en') },
      createElement(ModuleLayer.Provider, { value: { shown, watched: false } },
        createElement('section', { hidden: !shown }, createElement(Composer, { ...box, draft })))),
  ));
  return { draw, height: () => fieldRef.current?.style.height };
}

// The dictation bar takes the box's place, until the transcript lands in the box.
const dictate = () => Object.assign(dictation, { status: 'transcribing' });
const transcribed = (text: string) => act(async () => {
  dictation.status = 'idle';
  dictation.land?.(text);
});

test('a draft in a closed module takes the height of its text once the module opens', async () => {
  const { draw, height } = chatModule();
  await draw(false, DRAFT);
  const closed = height();
  await draw(true, DRAFT);
  assert.deepEqual({ closed, open: height() }, { closed: '', open: DRAFT_HEIGHT });
});

test('a draft that comes while the module is open takes the height of its text at once', async () => {
  const { draw, height } = chatModule();
  await draw(true);
  assert.equal(height(), '');
  await draw(true, DRAFT);
  assert.equal(height(), DRAFT_HEIGHT);
});

test('a transcript takes the height of its text as the box comes back from the dictation bar', async () => {
  const { draw, height } = chatModule();
  dictate();
  await draw(true);
  assert.equal(height(), undefined);
  await transcribed(DRAFT);
  assert.equal(height(), DRAFT_HEIGHT);
});

test('a transcript that lands after the module closed takes the height of its text once it opens', async () => {
  const { draw, height } = chatModule();
  dictate();
  await draw(true);
  await draw(false);
  await transcribed(DRAFT);
  const closed = height();
  await draw(true);
  assert.deepEqual({ closed, open: height() }, { closed: '', open: DRAFT_HEIGHT });
});
