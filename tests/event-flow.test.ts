// @vitest-environment jsdom
// 핵심 행동을 화면에서 끝냈을 때 통계 이벤트가 정확한 이름·모양으로 한 번만 나가는지 확인한다(토스 SDK는 흉내).
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { log, kv, share } = vi.hoisted(() => {
  window.ReactNativeWebView = {};
  window.scrollTo = () => {};
  return { log: vi.fn<(v: unknown) => Promise<void>>(async () => {}), kv: new Map<string, string>(), share: { createLink: vi.fn<(v: unknown) => Promise<string>>(async () => 'https://toss.test/x'), sendMessage: vi.fn<(v: unknown) => Promise<void>>(async () => {}) } };
});
vi.mock('@apps-in-toss/web-framework', () => ({
  Analytics: { log },
  Storage: { getItem: async (k: string) => kv.get(k) ?? null, setItem: async (k: string, v: string) => void kv.set(k, v), removeItem: async (k: string) => void kv.delete(k) },
  Environment: { initialURL: '' },
  Review: { request: Object.assign(async () => {}, { isSupported: () => false }) },
  Share: share,

}));

import { App } from '../src/App';
import { fill, go, mount, tap, until } from './ui';

const event = (name: string) => ({ log_name: name, log_type: 'event', params: {} });
/** 지금까지 나간 행동 이벤트(화면 이벤트 제외) */
const events = () => log.mock.calls.map((c) => c[0] as { log_type: string }).filter((e) => e.log_type === 'event');

let unmount = () => {};
// 여러 곳에서 동시에 처음 부르면 흉내 대신 진짜 SDK가 섞이는 일이 있어 먼저 한 번 불러 둔다.
await import('@apps-in-toss/web-framework');
beforeEach(async () => {
  log.mockClear();
  unmount = await mount(App);
});
afterEach(() => unmount());

it('바로 비교: 결과를 보면 comparison_completed, 저장하면 comparison_saved', async () => {
  await go('/quick');
  await fill('[aria-label^="자리 가로"]', '900');
  await fill('[aria-label^="제품 가로"]', '800');
  expect(events()).toEqual([]);
  await tap('결과 보기');
  await until(() => events().length, '비교 이벤트');
  expect(events()).toEqual([event('comparison_completed')]);
  await tap('내 공간과 제품으로 저장하기');
  await until(() => events().length >= 2, '저장 이벤트');
  expect(events()).toEqual([event('comparison_completed'), event('comparison_saved')]);
});

it('등록한 제품 비교도 같은 이벤트를 보낸다(앞 테스트에서 저장한 자리·제품 사용)', async () => {
  await go('/');
  await go('/compare');
  await until(() => document.querySelector('.pick'), '제품 후보');
  const { act } = await import('react');
  await act(async () => document.querySelector<HTMLButtonElement>('.pick')!.click());
  await tap('비교하기');
  await tap('비교 기록 저장');
  await until(() => events().length >= 2, '저장 이벤트');
  expect(events()).toEqual([event('comparison_completed'), event('comparison_saved')]);
});
