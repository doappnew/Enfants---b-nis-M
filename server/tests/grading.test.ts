import { describe, expect, it } from 'vitest';
import { appreciationFor, mergeConfig, ranks, studentResult, subjectAverage } from '../src/lib/grading.js';

const cfg = mergeConfig();
const g = (kind: string, score: number | null, max = 20, weight = 1) => ({ assessmentId: Math.random().toString(), kind, weight, max, score });

describe('calcul des moyennes', () => {
  it('pondère les types d\'évaluation (composition = 2 × devoir)', () => {
    // devoir 10/20 (poids 1) + composition 16/20 (poids 2) → (10 + 32) / 3 = 14
    expect(subjectAverage([g('DEVOIR', 10), g('COMPOSITION', 16)], cfg)).toBe(14);
  });
  it('ramène les notes au barème (15/30 = 10/20)', () => {
    expect(subjectAverage([g('DEVOIR', 15, 30)], cfg)).toBe(10);
  });
  it('ignore les notes absentes et renvoie null sans aucune note', () => {
    expect(subjectAverage([g('DEVOIR', null)], cfg)).toBeNull();
    expect(subjectAverage([g('DEVOIR', 12), g('DEVOIR', null)], cfg)).toBe(12);
  });
  it('moyenne générale pondérée par les coefficients, matières sans note exclues', () => {
    const r = studentResult([
      { subjectId: 'm', name: 'Maths', coefficient: 4, grades: [g('DEVOIR', 15)] },
      { subjectId: 'f', name: 'Français', coefficient: 3, grades: [g('DEVOIR', 10)] },
      { subjectId: 'e', name: 'EPS', coefficient: 1, grades: [] },
    ], cfg);
    expect(r.average).toBe(12.86); // (15×4 + 10×3) / 7
    expect(r.totalCoefficients).toBe(7);
    expect(r.subjects[2].average).toBeNull();
  });
  it('le barème est configurable (primaire sur 10)', () => {
    const c10 = mergeConfig({ scale: 10, passMark: 5 });
    expect(subjectAverage([g('DEVOIR', 15, 20)], c10)).toBe(7.5);
  });
  it('classement avec ex æquo et élèves non classés', () => {
    expect(ranks([15, 12, 15, null, 9])).toEqual([1, 3, 1, null, 4]);
  });
  it('appréciation selon les seuils configurés', () => {
    expect(appreciationFor(17, cfg)).toBe('Excellent');
    expect(appreciationFor(10, cfg)).toBe('Passable');
    expect(appreciationFor(3, cfg)).toBe('Très insuffisant');
    expect(appreciationFor(null, cfg)).toBeNull();
  });
});
