import { describe, expect, it } from 'vitest';
import { toCsv } from '../../src/lib/csv';
import { buildSetClause, likePattern } from '../../src/lib/sql';

describe('toCsv', () => {
  it('writes a header and quotes values that need it', () => {
    const csv = toCsv([{ name: 'Widget, large', note: 'say "hi"', qty: 3, empty: null }], ['name', 'note', 'qty', 'empty']);
    expect(csv).toBe('name,note,qty,empty\n"Widget, large","say ""hi""",3,\n');
  });
});

describe('sql helpers', () => {
  it('buildSetClause only uses whitelisted columns and skips undefined', () => {
    const result = buildSetClause({ name: 'x', reorderLevel: 3, hacker: 'DROP', sku: undefined }, {
      name: 'name',
      sku: 'sku',
      reorderLevel: 'reorder_level',
    });
    expect(result).toEqual({ assignments: ['name = $1', 'reorder_level = $2'], values: ['x', 3] });
  });

  it('likePattern escapes wildcards', () => {
    expect(likePattern('50%_off')).toBe('%50\\%\\_off%');
  });
});
