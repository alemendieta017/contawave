import { FRIENDLY_MONTH_NAMES, getFriendlyPeriodName } from '@/shared/domain/utils/date.utils';

describe('date.utils', () => {
  describe('FRIENDLY_MONTH_NAMES', () => {
    it('contains all 12 Spanish month names in order', () => {
      expect(FRIENDLY_MONTH_NAMES).toEqual([
        'Enero',
        'Febrero',
        'Marzo',
        'Abril',
        'Mayo',
        'Junio',
        'Julio',
        'Agosto',
        'Septiembre',
        'Octubre',
        'Noviembre',
        'Diciembre',
      ]);
    });
  });

  describe('getFriendlyPeriodName', () => {
    it.each([
      ['2026-01', 'Enero 2026'],
      ['2026-02', 'Febrero 2026'],
      ['2026-08', 'Agosto 2026'],
      ['2025-12', 'Diciembre 2025'],
    ])('formats valid period %s as %s', (input, expected) => {
      expect(getFriendlyPeriodName(input)).toBe(expected);
    });

    it.each(['', '2026', '2026-00', '2026-13', '2026-xx', 'invalid'])(
      'returns malformed period %s unchanged',
      (input) => {
        expect(getFriendlyPeriodName(input)).toBe(input);
      },
    );
  });
});
