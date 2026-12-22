// 바로 비교: 등록 없이 자리와 제품 크기만으로 비교하고, 원하면 공간·제품·비교 기록으로 한 번에 저장한다(순수 함수).
// 원칙은 같다: 모르는 값은 null로 두고, 설치 여유를 확인하지 않았으면 '추가 확인 필요'가 나온다.
import { PRODUCT_LABEL, TARGET_LABEL, TARGET_TO_PRODUCT } from './catalog';
import { newId, recordComparison, upsertMeasurement, upsertProduct, upsertSpace, type Change } from './records';
import { DIM_KEYS, LIMITS, type AppState, type Dims, type MeasuredValue, type Measurement, type Product, type TargetKind } from './types';

export interface QuickInput {
  kind: TargetKind;
  /** 이미 저장한 측정 대상에서 시작했으면 그 값을 그대로 쓴다 */
  measurement?: Measurement;
  space: Dims;
  product: Dims;
  /** 설치 여유와 문 여는 공간이 필요 없다고 사용자가 확인했는가. 아니면 '확인 안 함'(null) */
  noClearance: boolean;
  measuredOn: string | null;
}

/** 가로·깊이·높이 중 한 방향이라도 자리와 제품 크기가 모두 있어야 비교할 뜻이 있다 */
export function canQuickCompare(space: Dims, product: Dims): boolean {
  return DIM_KEYS.some((k) => space[k] != null && product[k] != null);
}

export function quickProductName(kind: TargetKind): string {
  const category = TARGET_TO_PRODUCT[kind];
  return category ? PRODUCT_LABEL[category] : '비교한 제품';
}

export function buildQuick(q: QuickInput, now: Date = new Date()): { measurement: Measurement; product: Product } {
  const iso = now.toISOString();
  const value = (mm: number | null): MeasuredValue | null => (mm == null ? null : { mm, origin: 'DIRECT', photo: null });
  const ease = q.noClearance ? 0 : null;
  return {
    measurement: q.measurement ?? {
      id: newId('m', now),
      spaceId: '',
      name: q.kind === 'OTHER' ? '바로 비교한 자리' : TARGET_LABEL[q.kind],
      kind: q.kind,
      width: value(q.space.width),
      depth: value(q.space.depth),
      height: value(q.space.height),
      frontSpace: null,
      measuredOn: q.measuredOn,
      photoIds: [],
      note: '',
      createdAt: iso,
      updatedAt: iso,
    },
    product: {
      id: newId('p', now),
      name: quickProductName(q.kind),
      category: TARGET_TO_PRODUCT[q.kind] ?? 'OTHER',
      maker: '',
      model: '',
      size: { ...q.product },
      packageSize: null,
      clearance: { left: ease, right: ease, rear: ease, top: ease },
      doorOpenMm: ease,
      source: 'OTHER',
      sourceUrl: '',
      note: '',
      createdAt: iso,
      updatedAt: iso,
    },
  };
}

export const QUICK_SPACE_NAME = '우리 집';

/**
 * 바로 비교한 값을 공간·측정 대상·제품·비교 기록으로 한 번에 저장한다.
 * 새 자리는 '우리 집' 공간(없으면 만든다)에 넣는다. 한도를 넘으면 LimitError를 던져 아무것도 저장하지 않는다.
 */
export function saveQuick(s: AppState, measurement: Measurement, product: Product, name: string, now: Date = new Date()): Change {
  let next = s;
  let m = measurement;
  if (!s.measurements.some((x) => x.id === m.id)) {
    let space = s.spaces.find((x) => x.name === QUICK_SPACE_NAME);
    if (!space) {
      const iso = now.toISOString();
      space = { id: newId('s', now), name: QUICK_SPACE_NAME, category: 'OTHER', note: '', createdAt: iso, updatedAt: iso };
      next = upsertSpace(next, space, now);
    }
    m = { ...m, spaceId: space.id };
    next = upsertMeasurement(next, m, now).state;
  }
  const p = { ...product, name: name.trim().slice(0, LIMITS.name) || product.name };
  next = upsertProduct(next, p, now);
  const r = recordComparison(next, m.id, p.id, null, now);
  if (!r) throw new Error('missing');
  return { state: r.state, dropPhotos: [] };
}
