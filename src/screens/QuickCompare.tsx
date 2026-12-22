// 바로 비교: 공간·제품을 등록하지 않고 자리와 제품 크기를 한 화면에 적어 결과를 본다. 저장은 선택.
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ChipGroup, Field, LengthInput } from '../components/forms';
import { useOverlay } from '../components/overlay';
import { ResultView } from '../components/ResultView';
import { Button, Header, Notice, Screen, SectionTitle } from '../components/ui';
import { TARGET_LABEL } from '../domain/catalog';
import { compare } from '../domain/comparison';
import { buildQuick, canQuickCompare, quickProductName, saveQuick } from '../domain/quick';
import { LimitError } from '../domain/records';
import { DIM_KEYS, LIMITS, type DimKey, type Dims, type Measurement, type Product, type TargetKind } from '../domain/types';
import { parseLength, type Unit } from '../domain/units';
import { logEvent } from '../platform/toss';
import { useApp } from '../state/store';
import { maybeRequestReview } from '../storage/review';
import { today } from './format';
import { DIM_LABEL, parseError } from './labels';
import { dimsText } from './Products';

type Texts = Record<DimKey, string>;
const EMPTY: Texts = { width: '', depth: '', height: '' };

function parseAll(t: Texts, unit: Unit): { dims: Dims; errors: Record<DimKey, string | null> } {
  const dims: Dims = { width: null, depth: null, height: null };
  const errors: Record<DimKey, string | null> = { width: null, depth: null, height: null };
  for (const k of DIM_KEYS) {
    if (!t[k].trim()) continue;
    const r = parseLength(t[k], unit);
    if (r.ok) dims[k] = r.mm;
    else errors[k] = parseError(r);
  }
  return { dims, errors };
}

export function QuickCompare() {
  const { state, commit } = useApp();
  const { toast } = useOverlay();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const unit = state.displayUnit;
  const saved = state.measurements.find((m) => m.id === params.get('m'));

  const [kind, setKind] = useState<TargetKind>(saved?.kind ?? 'FRIDGE_SPOT');
  const [space, setSpace] = useState<Texts>(EMPTY);
  const [product, setProduct] = useState<Texts>(EMPTY);
  const [ease, setEase] = useState<'UNKNOWN' | 'NONE'>('UNKNOWN');
  const [shown, setShown] = useState<{ measurement: Measurement; product: Product } | null>(null);
  const [name, setName] = useState('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  const s = parseAll(space, unit);
  const p = parseAll(product, unit);
  const spaceDims: Dims = saved ? { width: saved.width?.mm ?? null, depth: saved.depth?.mm ?? null, height: saved.height?.mm ?? null } : s.dims;
  const hasError = DIM_KEYS.some((k) => p.errors[k] || (!saved && s.errors[k]));
  const ready = !hasError && canQuickCompare(spaceDims, p.dims);

  /** 입력을 바꾸면 이전 결과를 남기지 않는다(다른 값의 결과로 오해 방지) */
  const reset = () => {
    setShown(null);
    setStatus('idle');
  };

  function show() {
    setShown(buildQuick({ kind, measurement: saved, space: spaceDims, product: p.dims, noClearance: ease === 'NONE', measuredOn: today() }));
    setStatus('idle');
    void logEvent('comparison_completed');
  }

  async function save() {
    if (!shown || status !== 'idle') return;
    setStatus('saving');
    let limit = false;
    const ok = await commit((st) => {
      try {
        return saveQuick(st, shown.measurement, shown.product, name);
      } catch (e) {
        limit = e instanceof LimitError;
        throw e;
      }
    });
    if (!ok) {
      setStatus('idle');
      return toast(limit ? '저장할 수 있는 개수를 넘었어요. 안 쓰는 공간이나 제품을 지워 주세요' : '저장하지 못했어요. 다시 시도해 주세요');
    }
    setStatus('saved');
    toast('자리와 제품, 비교 기록을 저장했어요');
    void logEvent('comparison_saved');
    void maybeRequestReview();
  }

  const inputs = (texts: Texts, set: (t: Texts) => void, errors: Record<DimKey, string | null>, prefix: string) => (
    <div className="three-col">
      {DIM_KEYS.map((k) => (
        <Field key={k} label={DIM_LABEL[k]} error={errors[k]}>
          <LengthInput
            label={`${prefix} ${DIM_LABEL[k]}`}
            value={texts[k]}
            unit={unit}
            placeholder="0"
            onChange={(v) => {
              reset();
              set({ ...texts, [k]: v });
            }}
          />
        </Field>
      ))}
    </div>
  );

  return (
    <Screen
      footer={
        !shown && (
          <Button disabled={!ready} onClick={show}>
            결과 보기
          </Button>
        )
      }
    >
      <Header title="바로 비교하기" />
      <p className="hint">아는 치수만 적어도 돼요. 가로·깊이·높이 중 하나는 양쪽 모두 적어 주세요.</p>

      <SectionTitle>놓을 자리</SectionTitle>
      {saved ? (
        <Notice>
          {saved.name} · {dimsText(spaceDims, unit)}
        </Notice>
      ) : (
        <>
          <select
            className="input"
            value={kind}
            aria-label="자리 종류"
            onChange={(e) => {
              reset();
              setKind(e.target.value as TargetKind);
            }}
          >
            {(Object.keys(TARGET_LABEL) as TargetKind[]).map((k) => (
              <option key={k} value={k}>
                {TARGET_LABEL[k]}
              </option>
            ))}
          </select>
          {inputs(space, setSpace, s.errors, '자리')}
        </>
      )}

      <SectionTitle>제품 크기</SectionTitle>
      {inputs(product, setProduct, p.errors, '제품')}
      <Field label="설치 여유와 문 여는 공간" hint="냉장고·세탁기는 벽과 띄울 거리가 필요할 수 있어요. 모르면 그대로 두세요.">
        <ChipGroup
          label="설치 여유와 문 여는 공간"
          value={ease}
          options={[
            { value: 'UNKNOWN', label: '아직 몰라요' },
            { value: 'NONE', label: '필요 없는 걸 확인했어요' },
          ]}
          onChange={(v) => {
            reset();
            setEase(v);
          }}
        />
      </Field>

      {shown && (
        <section className="result-block" aria-label="비교 결과">
          <SectionTitle>비교 결과</SectionTitle>
          <ResultView result={compare(shown.measurement, shown.product)} passage={null} unit={unit} />
          {status === 'saved' ? (
            <Button onClick={() => navigate('/', { replace: true })}>홈에서 확인하기</Button>
          ) : (
            <>
              <Field label="제품 이름" hint="자리 치수는 오늘 직접 잰 값으로 저장돼요. 설치 여유 같은 정보는 나중에 채울 수 있어요.">
                <input className="input" value={name} maxLength={LIMITS.name} placeholder={quickProductName(kind)} aria-label="제품 이름" onChange={(e) => setName(e.target.value)} />
              </Field>
              <Button disabled={status === 'saving'} onClick={save}>
                내 공간과 제품으로 저장하기
              </Button>
            </>
          )}
        </section>
      )}
    </Screen>
  );
}
