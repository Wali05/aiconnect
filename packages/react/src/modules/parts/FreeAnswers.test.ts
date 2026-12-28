// The name of the account that answers the chat, which TensorPass's free answers give while no wallet or account is
// connected: the name each connection state gives, then the two notes that carry it, drawn with the module's own
// frame: the one under a question whose images or pages the model did not read, and the one on an image of the
// question box.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { answeringState } from '@tensorpass/aiconnect';
import type { ConnectionState, ProviderSession } from '@tensorpass/aiconnect';
import { UNKNOWN_READS } from '@tensorpass/aiconnect/attachments';
import { builtInMessages } from '../../messages.ts';
import { builtInModuleMessages } from '../../moduleMessages.ts';
import type { Locale } from '../../pickerMessages.ts';
import type { ChatTurn } from '../../useAiChat.ts';
import { builtInWebMessages } from '../../webAccountMessages.ts';
import type { ModuleChat } from './useModuleChat.ts';

// What the stand-ins below give the frame. The real provider always draws the checking state on the server, and a file
// joins the question box only from an event of the page.
const page: { context: unknown; attachments: unknown } = { context: null, attachments: null };
Object.assign(globalThis, { freeAnswersTestPage: page });

const STAND_INS = new Map([
  ['/AiConnectProvider.tsx', 'export const useAiConnect = () => globalThis.freeAnswersTestPage.context;'],
  ['/useAttachments.ts', 'export const useAttachments = () => globalThis.freeAnswersTestPage.attachments;'],
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const standIn = [...STAND_INS].find(([name]) => specifier.endsWith(name))?.[1];
    return standIn
      ? { url: `data:text/javascript,${encodeURIComponent(standIn)}`, shortCircuit: true }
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

const { accountName } = await import('./FreeAnswers.tsx');
const { ChatFrame } = await import('./ChatFrame.tsx');
const { PartsProvider } = await import('./PartsProvider.tsx');

const NO_ACTION = () => undefined;
const SIGNING_IN: ConnectionState = { status: 'signingIn', account: 'tensorpass' };
const session = { providerId: 'tensorpass', model: 'free' } as ProviderSession;
const FREE: ConnectionState = { status: 'noWallet', free: { session, left: 2 } };
const FREE_ENDED: ConnectionState = { status: 'noWallet', free: { left: 0, ended: 'free_used' } };
const OPEN_ROUTER: ConnectionState = {
  status: 'connected', providerName: 'OpenRouter', account: 'openrouter', session, reads: { image: false, pdf: false },
};

// The frame of a chat whose last question had 2 images the model did not read, with another in the question box.
function drawnFrame(state: ConnectionState, locale: Locale = 'en'): string {
  const client = {
    state, subscribe: () => NO_ACTION, webAccounts: ['tensorpass'], walletHost: null, localAccess: 'unknown',
    walletRoute: { kind: 'install', browser: 'other', url: 'https://wallet.example' },
  };
  page.context = {
    client, state, locale, messages: builtInMessages[locale], moduleMessages: builtInModuleMessages[locale],
    webMessages: builtInWebMessages[locale],
  };
  page.attachments = {
    policy: {}, items: [{ id: 'f1', name: 'cover.png', size: 2048, kind: 'image', prepared: null }], note: null,
    add: NO_ACTION, remove: NO_ACTION, clear: NO_ACTION, ready: [], reading: true,
  };
  const turns: ChatTurn[] = [{ question: 'What does it say?', answer: 'Nothing I can read.', tools: [], unread: 2 }];
  const chat = {
    turns, busy: false, error: null, refusal: null, pendingQuestion: null, dictation: null, draft: '',
    reads: answeringState(state)?.reads ?? UNKNOWN_READS, linkAllowed: () => false,
  } as unknown as ModuleChat;
  return renderToStaticMarkup(createElement(PartsProvider, {
    locale,
    children: createElement(ChatFrame, {
      module: { system: 'Help', attachments: {} }, chat, title: 'Ask AI', titleId: 'title', fieldRef: { current: null },
    }),
  }));
}

const textOf = (html: string, className: string) => (
  new RegExp(`<p class="${className}"[^>]*>([^<]*)</p>`).exec(html)?.[1]
);

test('the account is the connected one, or TensorPass for its free answers, ended or not', () => {
  assert.equal(accountName(OPEN_ROUTER), 'OpenRouter');
  assert.equal(accountName(FREE), 'TensorPass');
  assert.equal(accountName(FREE_ENDED), 'TensorPass');
});

test('no account has a name while nothing answers the page', () => {
  const unanswered: ConnectionState[] = [
    { status: 'noWallet' }, { status: 'checking' }, { status: 'disconnected' }, { status: 'connecting' },
    SIGNING_IN, { status: 'error', message: 'The wallet did not answer.' },
  ];
  for (const state of unanswered) {
    assert.equal(accountName(state), '', state.status);
  }
});

test('the note on the images a free answer did not read names TensorPass, once the free answers ended too', () => {
  for (const state of [FREE, FREE_ENDED]) {
    assert.equal(textOf(drawnFrame(state), 'aic-unread'),
      'Images or pages not sent to TensorPass, which does not read them: 2.');
  }
  assert.equal(textOf(drawnFrame(FREE, 'fr'), 'aic-unread'),
    'Images ou pages non envoyées à TensorPass, qui ne les lit pas\u00a0: 2.');
  assert.equal(textOf(drawnFrame(OPEN_ROUTER), 'aic-unread'),
    'Images or pages not sent to OpenRouter, which does not read them: 2.');
});

test('the notes on unread images stay away while the visitor signs in, when no account has a name', () => {
  const html = drawnFrame(SIGNING_IN);
  assert.ok(html.includes('What does it say?'), 'the question still shows');
  assert.doesNotMatch(html, /aic-unread|aic-chips-note|not sent to|Not read by/);
});

test('an image in the question box says that the free answers do not read it', () => {
  const html = drawnFrame(FREE);
  assert.equal(textOf(html, 'aic-chips-note'), 'Not read by TensorPass');
  assert.match(html, /<li class="aic-chip" data-kind="image"[^>]* data-unread="true" title="Not read by TensorPass">/);
  assert.equal(textOf(drawnFrame(OPEN_ROUTER), 'aic-chips-note'), 'Not read by OpenRouter');
});
