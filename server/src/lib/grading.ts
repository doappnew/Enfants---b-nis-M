/**
 * Calcul des moyennes — fonctions pures (sans accès base), entièrement testables.
 * Les règles sont configurables : barème, note de passage, poids par type d'évaluation, appréciations.
 */
export interface GradingConfig {
  scale: number;                        // barème de la moyenne (20 au Bénin pour le secondaire, 10 possible au primaire)
  passMark: number;                     // moyenne minimale de passage, sur `scale`
  kindWeights: Record<string, number>;  // poids par type d'évaluation (DEVOIR, INTERROGATION, COMPOSITION, EXAMEN…)
  appreciations: { min: number; label: string }[]; // seuils sur `scale`, du plus haut au plus bas
  decimals: number;
  rankEnabled: boolean;
}

export const DEFAULT_GRADING: GradingConfig = {
  scale: 20, passMark: 10, decimals: 2, rankEnabled: true,
  kindWeights: { INTERROGATION: 1, DEVOIR: 1, COMPOSITION: 2, EXAMEN: 2 },
  appreciations: [
    { min: 16, label: 'Excellent' }, { min: 14, label: 'Très bien' }, { min: 12, label: 'Bien' },
    { min: 10, label: 'Passable' }, { min: 8, label: 'Insuffisant' }, { min: 0, label: 'Très insuffisant' },
  ],
};

export function mergeConfig(c?: Partial<GradingConfig> | null): GradingConfig {
  return { ...DEFAULT_GRADING, ...(c ?? {}), kindWeights: { ...DEFAULT_GRADING.kindWeights, ...(c?.kindWeights ?? {}) } };
}

export const round = (n: number, d: number) => { const f = 10 ** d; return Math.round((n + Number.EPSILON) * f) / f; };

export interface GradeInput { assessmentId: string; kind: string; weight: number; max: number; score: number | null }
export interface SubjectInput { subjectId: string; name: string; coefficient: number; grades: GradeInput[] }
export interface SubjectResult { subjectId: string; name: string; coefficient: number; average: number | null; points: number | null }
export interface StudentResult { subjects: SubjectResult[]; average: number | null; totalPoints: number; totalCoefficients: number }

/** Moyenne d'une matière : moyenne pondérée des notes ramenées au barème. Les absences (note vide) sont ignorées. */
export function subjectAverage(grades: GradeInput[], cfg: GradingConfig): number | null {
  let num = 0, den = 0;
  for (const g of grades) {
    if (g.score === null || g.max <= 0) continue;
    const w = g.weight * (cfg.kindWeights[g.kind] ?? 1);
    num += (g.score / g.max) * cfg.scale * w;
    den += w;
  }
  return den === 0 ? null : round(num / den, cfg.decimals);
}

/** Moyenne générale : moyenne des matières pondérée par les coefficients (matières sans note exclues). */
export function studentResult(subjects: SubjectInput[], cfg: GradingConfig): StudentResult {
  const out: SubjectResult[] = subjects.map((s) => {
    const average = subjectAverage(s.grades, cfg);
    return { subjectId: s.subjectId, name: s.name, coefficient: s.coefficient, average, points: average === null ? null : round(average * s.coefficient, cfg.decimals) };
  });
  const counted = out.filter((s) => s.average !== null);
  const totalCoefficients = counted.reduce((a, s) => a + s.coefficient, 0);
  const totalPoints = counted.reduce((a, s) => a + (s.average as number) * s.coefficient, 0);
  return {
    subjects: out, totalCoefficients, totalPoints: round(totalPoints, cfg.decimals),
    average: totalCoefficients === 0 ? null : round(totalPoints / totalCoefficients, cfg.decimals),
  };
}

/** Rang "compétition" : les ex æquo partagent le même rang (1, 2, 2, 4). Les élèves sans moyenne ne sont pas classés. */
export function ranks(averages: (number | null)[]): (number | null)[] {
  return averages.map((a) => (a === null ? null : 1 + averages.filter((b) => b !== null && b > a).length));
}

export function appreciationFor(avg: number | null, cfg: GradingConfig): string | null {
  if (avg === null) return null;
  const sorted = [...cfg.appreciations].sort((a, b) => b.min - a.min);
  return sorted.find((a) => avg >= a.min)?.label ?? null;
}
