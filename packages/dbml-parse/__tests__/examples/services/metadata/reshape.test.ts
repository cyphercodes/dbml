import { describe, expect, it } from 'vitest';
import {
  OverlapValueKind,
  RESHAPE,
  type OverlapTarget,
} from '@/core/global_modules/metadata/overlap';
import {
  BlockExpressionNode,
  ElementDeclarationNode,
  FunctionApplicationNode,
  ProgramNode,
  SyntaxNode,
} from '@/core/types/nodes';
import { TokenPosition } from '@/core/types/schemaJson';
import { parse } from '../../../utils';

// Pluck the inline value node of the first `key: value` field inside the body
// of the first element in `source` — i.e. exactly the `sub.body?.callee` that
// the validation pass feeds to RESHAPE[...].validate. Parsing a real snippet
// (rather than fabricating AST) keeps this test honest about the input type.
function fieldValueNode (source: string): SyntaxNode | undefined {
  const ast = (parse(source).getValue() as { ast: ProgramNode }).ast;
  const element = ast.body[0] as ElementDeclarationNode;
  const body = element.body as BlockExpressionNode;
  const field = body.body[0] as ElementDeclarationNode;
  const fieldBody = field.body;
  return fieldBody instanceof FunctionApplicationNode ? fieldBody.callee : undefined;
}

const noteFieldNode = (value: string) =>
  fieldValueNode(`Metadata Table public.users {\n  note: ${value}\n}`);
const colorFieldNode = (value: string) =>
  fieldValueNode(`Metadata Table public.users {\n  headercolor: ${value}\n}`);

const TOKEN = { start: { offset: 0, line: 1, column: 1 }, end: { offset: 0, line: 1, column: 1 } } as TokenPosition;

describe('[unit] RESHAPE overlap behaviour table', () => {
  it('is total over OverlapValueKind', () => {
    expect(Object.keys(RESHAPE).sort()).toEqual(
      Object.values(OverlapValueKind).sort(),
    );
  });

  describe('validate (pre-extraction, against the value AST node)', () => {
    it('Note accepts a quoted string and rejects a non-string', () => {
      expect(RESHAPE[OverlapValueKind.Note].validate(noteFieldNode("'hi'"))).toBe(true);
      expect(RESHAPE[OverlapValueKind.Note].validate(noteFieldNode('42'))).toBe(false);
    });

    it('Color/HeaderColor accept a color literal or none and reject a string', () => {
      expect(RESHAPE[OverlapValueKind.Color].validate(colorFieldNode('#fff'))).toBe(true);
      expect(RESHAPE[OverlapValueKind.Color].validate(colorFieldNode('none'))).toBe(true);
      expect(RESHAPE[OverlapValueKind.Color].validate(colorFieldNode("'red'"))).toBe(false);

      expect(RESHAPE[OverlapValueKind.HeaderColor].validate(colorFieldNode('#fff'))).toBe(true);
      expect(RESHAPE[OverlapValueKind.HeaderColor].validate(colorFieldNode("'red'"))).toBe(false);
    });

    it('treats an absent value node as invalid (caller skips it separately)', () => {
      expect(RESHAPE[OverlapValueKind.Note].validate(undefined)).toBe(false);
    });

    it('carries the value-type message fragment the caller splices into the diagnostic', () => {
      expect(RESHAPE[OverlapValueKind.Note].message).toBe('a string');
      expect(RESHAPE[OverlapValueKind.Color].message).toBe("a color literal or 'none'");
      expect(RESHAPE[OverlapValueKind.HeaderColor].message).toBe("a color literal or 'none'");
    });
  });

  describe('assign (post-extraction, reshapes the scalar onto the typed field)', () => {
    it('Note writes { value, token } onto .note, stringifying the value', () => {
      const el = {} as OverlapTarget;
      RESHAPE[OverlapValueKind.Note].assign(el, 42, TOKEN);
      expect((el as { note?: unknown }).note).toEqual({ value: '42', token: TOKEN });
    });

    it('Color writes the raw value onto .color', () => {
      const el = {} as OverlapTarget;
      RESHAPE[OverlapValueKind.Color].assign(el, '#fff', TOKEN);
      expect((el as { color?: unknown }).color).toBe('#fff');
    });

    it('HeaderColor writes the raw value onto .headerColor (not .color)', () => {
      const el = {} as OverlapTarget;
      RESHAPE[OverlapValueKind.HeaderColor].assign(el, '#fff', TOKEN);
      expect((el as { headerColor?: unknown }).headerColor).toBe('#fff');
      expect((el as { color?: unknown }).color).toBeUndefined();
    });
  });
});
