import { describe, expect, it } from 'vitest';
import { compare } from '../src/domain/comparison';
import { buildQuick, canQuickCompare, QUICK_SPACE_NAME, saveQuick, type QuickInput } from '../src/domain/quick';
import { LimitError } from '../src/domain/records';
import { emptyState, LIMITS, type Dims, type Space } from '../src/domain/types';
import { measurement, NOW, product } from './fixtures';

const none: Dims = { width: null, depth: null, height: null };
const input = (over: Partial<QuickInput> = {}): QuickInput => ({
  kind: 'FRIDGE_SPOT',
  space: { width: 920, depth: 750, height: 1850 },
  product: { width: 900, depth: 700, height: 1800 },
  noClearance: false,
  measuredOn: '2026-11-14',
  ...over,
});
const status = (q: QuickInput) => {
  const b = buildQuick(q, NOW);
  return compare(b.measurement, b.product, NOW).status;
};

describe('바로 비교', () => {
  it('한 방향이라도 양쪽 값이 있어야 비교한다', () => {
    expect(canQuickCompare(none, none)).toBe(false);
    expect(canQuickCompare({ ...none, width: 900 }, { ...none, height: 900 })).toBe(false);
    expect(canQuickCompare({ ...none, width: 900 }, { ...none, width: 800 })).toBe(true);
  });
  it('설치 여유를 모르면 충족으로 말하지 않고, 필요 없음을 확인하면 충족이다', () => {
    expect(status(input())).toBe('REVIEW');
    expect(status(input({ noClearance: true }))).toBe('FIT');
  });
  it('모르는 치수는 0이 아니라 null이고, 넘치면 초과가 확정된다', () => {
    const b = buildQuick(input({ space: { ...none, width: 890 }, product: { ...none, width: 900 } }), NOW);
    expect(b.measurement.depth).toBeNull();
    expect(b.product.size.depth).toBeNull();
    expect(compare(b.measurement, b.product, NOW).status).toBe('OVER');
  });
});

describe('바로 비교한 값 저장', () => {
  it('공간이 없으면 만들고 자리·제품·비교 기록을 함께 저장한다', () => {
    const b = buildQuick(input(), NOW);
    const s = saveQuick(emptyState(), b.measurement, b.product, ' 우리 냉장고 ', NOW).state;
    expect(s.spaces.map((x) => x.name)).toEqual([QUICK_SPACE_NAME]);
    expect(s.measurements[0]).toMatchObject({ spaceId: s.spaces[0].id, name: '냉장고 자리' });
    expect(s.products[0].name).toBe('우리 냉장고');
    expect(s.comparisons[0]).toMatchObject({ spaceName: QUICK_SPACE_NAME, result: { status: 'REVIEW' } });
  });
  it('두 번째 저장은 같은 공간에 넣는다', () => {
    const a = buildQuick(input(), NOW);
    const b = buildQuick(input({ kind: 'TV_SPOT' }), NOW);
    const s = saveQuick(saveQuick(emptyState(), a.measurement, a.product, '', NOW).state, b.measurement, b.product, '', NOW).state;
    expect(s.spaces).toHaveLength(1);
    expect(s.measurements).toHaveLength(2);
    expect(s.products.map((p) => p.name)).toEqual(['냉장고', 'TV']);
  });
  it('이미 잰 자리에서 시작하면 자리를 새로 만들지 않는다', () => {
    const space: Space = { id: 's1', name: '주방', category: 'KITCHEN', note: '', createdAt: NOW.toISOString(), updatedAt: NOW.toISOString() };
    const m = measurement();
    const b = buildQuick(input({ measurement: m }), NOW);
    const s = saveQuick({ ...emptyState(), spaces: [space], measurements: [m] }, b.measurement, b.product, '', NOW).state;
    expect(s.spaces).toHaveLength(1);
    expect(s.measurements).toHaveLength(1);
    expect(s.comparisons[0].spaceName).toBe('주방');
  });
  it('한도를 넘으면 아무것도 바꾸지 않는다', () => {
    const full = { ...emptyState(), products: Array.from({ length: LIMITS.products }, (_, i) => product({ id: `p${i}` })) };
    const b = buildQuick(input(), NOW);
    expect(() => saveQuick(full, b.measurement, b.product, '', NOW)).toThrow(LimitError);
    expect(full.spaces).toHaveLength(0);
  });
});
