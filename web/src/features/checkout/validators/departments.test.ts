import { COLOMBIA_DEPARTMENTS, isValidDepartment } from './departments';

describe('COLOMBIA_DEPARTMENTS', () => {
  it('lists the 32 departments plus Bogotá D.C.', () => {
    expect(COLOMBIA_DEPARTMENTS).toHaveLength(33);
  });

  it('has no duplicate entries', () => {
    expect(new Set(COLOMBIA_DEPARTMENTS).size).toBe(COLOMBIA_DEPARTMENTS.length);
  });

  it('keeps the accents and the capital district name', () => {
    expect(COLOMBIA_DEPARTMENTS).toContain('Bogotá D.C.');
    expect(COLOMBIA_DEPARTMENTS).toContain('Atlántico');
    expect(COLOMBIA_DEPARTMENTS).toContain('Nariño');
  });
});

describe('isValidDepartment', () => {
  it('accepts each department of the closed list', () => {
    for (const department of COLOMBIA_DEPARTMENTS) {
      expect(isValidDepartment(department)).toBe(true);
    }
  });

  it('rejects values outside the list, including a wrong accent', () => {
    expect(isValidDepartment('Narino')).toBe(false);
    expect(isValidDepartment('Bogota D.C.')).toBe(false);
    expect(isValidDepartment('Medellín')).toBe(false);
    expect(isValidDepartment('')).toBe(false);
  });
});
