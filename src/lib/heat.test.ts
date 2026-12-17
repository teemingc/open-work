import { describe, expect, it } from 'vitest';
import { heatShade } from './heat';

describe('heatShade', () => {
	const shade = (kind: 'work' | 'weekend' | 'holiday', hours: number) =>
		heatShade({ kind, hours, hoursPerDay: 8 });

	it('keeps a holiday worked at the target’s green until it runs over', () => {
		expect(shade('holiday', 2)).toBe(shade('work', 8));
		expect(shade('holiday', 8)).toBe(shade('work', 8));
		expect(shade('holiday', 10)).toBe(shade('work', 10));
		expect(shade('weekend', 8)).not.toBe(shade('holiday', 8));
	});
});
