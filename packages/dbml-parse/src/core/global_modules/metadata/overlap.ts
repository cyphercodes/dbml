import { MetadataTargetKind } from '@/core/types/symbol';
import { SyntaxNode } from '@/core/types/nodes';
import type {
  Color, Column, Note, Table, TableGroup, TokenPosition,
} from '@/core/types/schemaJson';
import { isExpressionAQuotedString, isValidColorOrNone } from '@/core/utils/validate';

// How a promoted overlap value must be reshaped onto the typed inline field.
export enum OverlapValueKind {
  Note = 'note',
  Color = 'color',
  HeaderColor = 'headercolor',
};

// The emitted schema elements an overlap key may promote onto. Each reshape
// behaviour narrows this union internally to the field it writes; the matrix
// (OVERLAP_KEYS) guarantees the kind is only ever paired with a target that
// has the corresponding field, which is what makes those narrowings sound.
export type OverlapTarget = Table | TableGroup | Note | Column;

// The two phase-specific behaviours of an overlap kind, co-located so a kind's
// validation and its reshape cannot drift out of sync:
//   - `validate` runs in the validation pass against the inline value AST node
//     (`sub.body?.callee`, which may be undefined) and reports whether it is an
//     admissible value for this kind. The caller owns CompileError construction;
//     `message` is the value-type fragment it splices into the diagnostic.
//   - `assign` runs in the interpret pass against the already-extracted scalar
//     plus its token, reshaping and writing it onto the typed inline field. It
//     is only sound after `validate` has passed for the same value (the
//     validate-before-assign precondition the casts below rely on).
interface ReshapeBehaviour {
  validate (valueNode?: SyntaxNode): boolean;
  assign (element: OverlapTarget, value: unknown, token: TokenPosition): void;
  message: string;
}

// Per-kind behaviour table. Total over OverlapValueKind, so adding a kind is a
// compile error until its validate/assign/message are supplied here — the
// exhaustiveness that replaces the two switch chains this used to feed.
export const RESHAPE: Record<OverlapValueKind, ReshapeBehaviour> = {
  [OverlapValueKind.Note]: {
    validate: (node) => isExpressionAQuotedString(node),
    // Validation guarantees a quoted string reached here; `value` is the
    // normalized note text.
    assign: (element, value, token) => {
      (element as Table | TableGroup | Column).note = { value: String(value), token };
    },
    message: 'a string',
  },
  [OverlapValueKind.Color]: {
    validate: (node) => isValidColorOrNone(node),
    // Validation guarantees a valid Color literal reached here.
    assign: (element, value) => {
      (element as TableGroup | Note).color = value as Color;
    },
    message: "a color literal or 'none'",
  },
  [OverlapValueKind.HeaderColor]: {
    validate: (node) => isValidColorOrNone(node),
    // Validation guarantees a valid Color literal reached here.
    assign: (element, value) => {
      (element as Table).headerColor = value as Color;
    },
    message: "a color literal or 'none'",
  },
};

// The inline field on the emitted element that an overlap key promotes onto.
export type OverlapInlineField = 'note' | 'color' | 'headerColor';

export interface OverlapKey {
  // The metadata key as it appears (lowercased) in the block. Matching against
  // user input is case-insensitive.
  metaKey: string;
  // The emitted element's typed inline field this key promotes onto.
  field: OverlapInlineField;
  // How the scalar value is reshaped before assignment.
  reshape: OverlapValueKind;
}

// Per-target-kind overlap matrix. A metadata key listed here for a target kind
// is (a) validated as the corresponding inline value type and (b) promoted onto
// the typed inline field, overriding any inline-declared value. Keys not listed
// for a target kind are plain custom metadata: not validated, not promoted.
//
// This is the single source of truth shared by validation
// (local_modules/metadata/validate.ts) and promotion
// (global_modules/program/interpret.ts).
export const OVERLAP_KEYS: Partial<Record<MetadataTargetKind, OverlapKey[]>> = {
  [MetadataTargetKind.Table]: [
    { metaKey: 'note', field: 'note', reshape: OverlapValueKind.Note },
    { metaKey: 'headercolor', field: 'headerColor', reshape: OverlapValueKind.HeaderColor },
  ],
  [MetadataTargetKind.TableGroup]: [
    { metaKey: 'note', field: 'note', reshape: OverlapValueKind.Note },
    { metaKey: 'color', field: 'color', reshape: OverlapValueKind.Color },
  ],
  [MetadataTargetKind.Note]: [
    { metaKey: 'color', field: 'color', reshape: OverlapValueKind.Color },
  ],
  [MetadataTargetKind.Column]: [
    { metaKey: 'note', field: 'note', reshape: OverlapValueKind.Note },
  ],
};

// Look up an overlap key (case-insensitive) for a target kind. Returns undefined
// when the key is plain custom metadata for that target kind.
export function findOverlapKey (kind: MetadataTargetKind | undefined, key: string): OverlapKey | undefined {
  if (!kind) return undefined;

  const entries = OVERLAP_KEYS[kind];
  if (!entries) return undefined;
  const lowered = key.toLowerCase();
  return entries.find((e) => e.metaKey === lowered);
}
