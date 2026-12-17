import { describe, expect, it } from 'vitest';
import { heatShade } from './heat';

describe('heatShade', () => {
	it('leaves a holiday worked uncoloured, however long', () => {
		for (const hours of [2, 8, 12]) {
			expect(heatShade({ kind: 'holiday', hours, hoursPerDay: 8 })).toBe('var(--muted)');
		}
	});
});
