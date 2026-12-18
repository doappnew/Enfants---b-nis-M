/** Pièces exigées à l'inscription, selon le niveau demandé (règles d'une école béninoise). */
export interface Req { kind: string; label: string; required: boolean; hint?: string }

export const DOC_LABELS: Record<string, string> = {
  acte_naissance: 'Acte de naissance',
  photo_identite: "Photo d'identité",
  carnet_vaccination: 'Carnet de vaccination',
  bulletin_precedent: 'Dernier bulletin (classe précédente)',
  attestation_scolarite: 'Certificat / attestation de scolarité',
  certificat_transfert: 'Certificat de transfert (exeat)',
  cep: "Certificat d'Études Primaires (CEP)",
  bepc: 'BEPC',
  diplome_precedent: 'Dernier diplôme obtenu',
  autre: 'Autre document',
};

const R = (kind: string, required = true, hint?: string): Req => ({ kind, label: DOC_LABELS[kind] ?? kind, required, hint });

/** Niveaux d'entrée : l'enfant n'a pas encore de scolarité antérieure. */
const ENTRY = new Set(['M1']);
const MATERNEL_CI = new Set(['M1', 'M2', 'CI']);

export function requirementsFor(levelCode: string, extra: string[] = []): Req[] {
  const code = levelCode.toUpperCase();
  const base = [R('acte_naissance'), R('photo_identite')];
  const out: Req[] = [...base];
  if (MATERNEL_CI.has(code)) out.push(R('carnet_vaccination'));
  if (code === 'M2' || code === 'CI') out.push(R('bulletin_precedent', false, "Si l'enfant était déjà scolarisé"));
  else if (code.startsWith('PRO-')) out.push(R('diplome_precedent', false, 'Le dernier diplôme ou certificat, le cas échéant'));
  else if (!ENTRY.has(code)) {
    out.push(R('bulletin_precedent'), R('attestation_scolarite'));
    if (code === '6E' || code === 'TECH-1A') out.push(R('cep'));
    if (code === '2NDE' || code === 'TECH-2NDE') out.push(R('bepc'));
  }
  if (!ENTRY.has(code) && !MATERNEL_CI.has(code) && !code.startsWith('PRO-')) out.push(R('certificat_transfert', false, "Si l'enfant vient d'un autre établissement"));
  for (const k of extra) if (!out.some((r) => r.kind === k)) out.push(R(k));
  return out;
}

/** Établissement et classe d'origine : exigés dès qu'une scolarité antérieure est attendue. */
export function previousSchoolRequired(levelCode: string): boolean {
  const c = levelCode.toUpperCase();
  return !ENTRY.has(c) && !MATERNEL_CI.has(c) && !c.startsWith('PRO-');
}
