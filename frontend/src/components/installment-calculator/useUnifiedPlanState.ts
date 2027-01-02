'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_CARD_SUGGESTED_ANNUAL_RATE,
  DEFAULT_LOAN_SUGGESTED_ANNUAL_RATE,
  applyUnifiedPlanOverrides,
  buildUnifiedPlan,
  computeUnifiedPlanSummary,
  type PlanChargeRule,
  type PlanLever,
} from '@sistema-contable/shared';
import type { UnifiedPlanComputed, UnifiedPlanProduct, UnifiedPlanState } from './types';

export function createEmptyUnifiedPlanState(params: {
  product: UnifiedPlanProduct;
  firstDue: string;
  eventDate: string;
  statementPeriod?: string;
  accountId?: string;
  isNew?: boolean;
}): UnifiedPlanState {
  const isLoan = params.product === 'loan';
  return {
    isNew: params.isNew ?? false,
    name: '',
    accountId: params.accountId ?? '',
    eventDate: params.eventDate,
    statementPeriod: params.statementPeriod ?? params.firstDue.slice(0, 7),
    firstDue: params.firstDue,
    startNumber: '',
    count: isLoan ? 12 : 6,
    pmt: 0,
    capital: 0,
    rate: isLoan ? DEFAULT_LOAN_SUGGESTED_ANNUAL_RATE : DEFAULT_CARD_SUGGESTED_ANNUAL_RATE,
    solve: 'capital',
    typed: { pmt: false, capital: false, rate: false },
    charges: [],
    overrides: {},
  };
}

export function useFlashDelta(value: number): number {
  const previous = useRef(value);
  const [delta, setDelta] = useState(0);

  useEffect(() => {
    const diff = value - previous.current;
    previous.current = value;
    if (!diff) return undefined;
    setDelta(diff);
    const timer = window.setTimeout(() => setDelta(0), 2500);
    return () => window.clearTimeout(timer);
  }, [value]);

  return delta;
}

function resolveNextSolveLever(params: {
  prevSolve: PlanLever;
  lever: PlanLever;
  empty: boolean;
  typed: Record<PlanLever, boolean>;
}): PlanLever {
  const { prevSolve, lever, empty, typed } = params;
  if (empty) {
    if (lever === 'rate') {
      return prevSolve === 'rate' ? 'capital' : prevSolve;
    }
    return lever;
  }
  if (!typed.pmt && lever !== 'pmt') return 'pmt';
  if (lever !== prevSolve) return prevSolve;
  if (lever === 'capital') return 'rate';
  if (lever === 'rate') return 'capital';
  return typed.capital ? 'rate' : 'capital';
}

export function useUnifiedPlanState(params: {
  product: UnifiedPlanProduct;
  initialState: UnifiedPlanState;
  decimalPlaces: number;
  statementDueOverride?: string | null;
}) {
  const { product, initialState, decimalPlaces, statementDueOverride } = params;
  const [state, setState] = useState<UnifiedPlanState>(initialState);
  const [undoState, setUndoState] = useState<UnifiedPlanState | null>(null);

  const suggestedAnnualRate =
    product === 'loan' ? DEFAULT_LOAN_SUGGESTED_ANNUAL_RATE : DEFAULT_CARD_SUGGESTED_ANNUAL_RATE;

  const effectiveFirstDue =
    product === 'card' && statementDueOverride ? statementDueOverride : state.firstDue;

  const computed: UnifiedPlanComputed = useMemo(() => {
    const effectiveRate = state.typed.rate ? state.rate : suggestedAnnualRate;
    const plan = buildUnifiedPlan({
      count: state.count,
      pmt: state.pmt,
      capital: state.capital,
      rate: effectiveRate,
      solve: state.solve,
      charges: state.charges,
      firstDue: effectiveFirstDue,
      decimalPlaces,
    });
    const rows = applyUnifiedPlanOverrides(plan.rows, state.overrides);
    const summary = computeUnifiedPlanSummary(
      plan,
      rows,
      state.overrides,
      state.charges,
      decimalPlaces,
    );
    const estimated = !state.typed.rate && state.solve !== 'rate';
    const startNumber = Math.max(1, Number(state.startNumber) || 1);

    return {
      plan,
      rows,
      summary,
      estimated,
      startNumber,
      effectiveFirstDue,
      effectiveRate: plan.ready ? plan.rate : effectiveRate,
      calculatorMeta: {
        solve: state.solve,
        typed: { ...state.typed },
        suggestedAnnualRate,
        skipDisbursementEntry:
          product === 'loan' && state.isNew && !state.typed.capital ? true : undefined,
      },
    };
  }, [state, effectiveFirstDue, decimalPlaces, suggestedAnnualRate, product]);

  const patch = useCallback((partial: Partial<UnifiedPlanState>) => {
    setState((prev) => ({ ...prev, ...partial }));
  }, []);

  const setLever = useCallback(
    (lever: PlanLever, value: number, empty = false) => {
      setState((prev) => {
        const typed = { ...prev.typed, [lever]: !empty };
        const solve = resolveNextSolveLever({
          prevSolve: prev.solve,
          lever,
          empty,
          typed,
        });
        typed[solve] = false;

        const currentValues = {
          pmt: computed.plan.pmt,
          capital: computed.plan.capital,
          rate: computed.plan.rate,
        };
        const frozen =
          solve !== prev.solve && computed.plan.ready
            ? { [prev.solve]: currentValues[prev.solve] }
            : {};

        return {
          ...prev,
          ...frozen,
          [lever]: value,
          typed,
          solve,
        };
      });
    },
    [computed.plan.pmt, computed.plan.capital, computed.plan.rate, computed.plan.ready],
  );

  const isAuto = useCallback(
    (lever: PlanLever) => computed.plan.ready && !state.typed[lever],
    [computed.plan.ready, state.typed],
  );

  const shownValue = useCallback(
    (lever: PlanLever): number | '' => {
      if (state.typed[lever]) return state[lever];
      if (!computed.plan.ready) return '';
      if (lever === 'pmt') return computed.plan.pmt;
      if (lever === 'capital') return computed.plan.capital;
      return computed.plan.rate;
    },
    [state, computed.plan.ready, computed.plan.pmt, computed.plan.capital, computed.plan.rate],
  );

  const setCell = useCallback((idx: number, key: string, value: number | string) => {
    setState((prev) => ({
      ...prev,
      overrides: {
        ...prev.overrides,
        [idx]: {
          ...prev.overrides[idx],
          [key]: value,
        },
      },
    }));
  }, []);

  const releaseCell = useCallback((idx: number, key: string) => {
    setState((prev) => {
      const existing = prev.overrides[idx];
      if (!existing) return prev;
      const nextRow = { ...existing };
      delete nextRow[key];
      const nextOverrides = { ...prev.overrides };
      if (Object.keys(nextRow).length === 0) {
        delete nextOverrides[idx];
      } else {
        nextOverrides[idx] = nextRow;
      }
      return { ...prev, overrides: nextOverrides };
    });
  }, []);

  const releaseRow = useCallback((idx: number) => {
    setState((prev) => {
      if (!prev.overrides[idx]) return prev;
      const nextOverrides = { ...prev.overrides };
      delete nextOverrides[idx];
      return { ...prev, overrides: nextOverrides };
    });
  }, []);

  const resetAllOverrides = useCallback(() => {
    setUndoState(state);
    setState((prev) => ({ ...prev, overrides: {} }));
  }, [state]);

  const addCharge = useCallback((charge: PlanChargeRule) => {
    setState((prev) => ({ ...prev, charges: [...prev.charges, charge] }));
  }, []);

  const removeCharge = useCallback(
    (chargeId: string) => {
      setUndoState(state);
      setState((prev) => ({
        ...prev,
        charges: prev.charges.filter((c) => c.id !== chargeId),
      }));
    },
    [state],
  );

  const saveUndoSnapshot = useCallback(() => {
    setUndoState(state);
  }, [state]);

  const undo = useCallback(() => {
    if (!undoState) return;
    setState(undoState);
    setUndoState(null);
  }, [undoState]);

  const isEdited = useCallback(
    (idx: number, key: string) => state.overrides[idx]?.[key] !== undefined,
    [state.overrides],
  );

  return {
    state,
    setState,
    computed,
    hasUndo: undoState !== null,
    patch,
    setLever,
    isAuto,
    shownValue,
    setCell,
    releaseCell,
    releaseRow,
    resetAllOverrides,
    addCharge,
    removeCharge,
    saveUndoSnapshot,
    undo,
    isEdited,
  };
}
