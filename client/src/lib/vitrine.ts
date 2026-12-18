import { Baby, BookOpen, GraduationCap, Hammer, Wrench } from 'lucide-react';

/** Informations de présentation de l'école (source : documents de la direction). Les montants, eux, viennent toujours de la base. */
export interface Order {
  slug: string; icon: typeof Baby; title: string; tag: string; short: string; long: string;
  levels: string[]; levelsTitle: string; hours: string; tone: string;
  feeOrder: 'MATERNEL' | 'PRIMAIRE' | 'SECONDAIRE_GENERAL' | 'TECHNIQUE_PROFESSIONNEL'; feePrefix?: string;
  admin: string[]; goals: string[];
}
const ADMIN_BASE = ['Direction', 'Secrétariat administratif', 'Bureau comptable'];
const ADMIN_SEC = ['Direction', 'Secrétariat', 'Bureau comptable'];
export const ORDERS: Order[] = [
  { slug: 'maternelle', icon: Baby, title: 'Maternelle', tag: '2 niveaux', short: 'Éveil, langage et découverte dans un cadre bienveillant et sécurisant.',
    long: "La maternelle accueille les plus jeunes dans un cadre rassurant, où l'on apprend en jouant : langage, motricité, vie en groupe et premières découvertes.",
    levelsTitle: 'Niveaux', levels: ['Maternelle 1', 'Maternelle 2'], hours: '8h30–11h30 · 15h00–17h00', tone: 'from-pink-500 to-orange-400', feeOrder: 'MATERNEL', admin: ADMIN_BASE,
    goals: ['Éveil et langage', 'Jeux éducatifs et fournitures ludiques', 'Apprentissage de la vie en groupe'] },
  { slug: 'primaire', icon: BookOpen, title: 'Primaire', tag: 'CI au CM2', short: "Les fondamentaux de la lecture, de l'écriture et du calcul, pour bien démarrer.",
    long: "Du CI au CM2, l'élève acquiert les bases solides en lecture, écriture, calcul et découverte du monde, avec un suivi régulier des résultats.",
    levelsTitle: 'Classes', levels: ['CI', 'CP', 'CE1', 'CE2', 'CM1', 'CM2'], hours: '7h00–12h00 · 14h30–17h00', tone: 'from-sky-500 to-blue-600', feeOrder: 'PRIMAIRE', admin: ADMIN_BASE,
    goals: ['Lecture, écriture, calcul', 'Suivi des résultats en ligne', 'Préparation au passage en 6e'] },
  { slug: 'secondaire', icon: GraduationCap, title: 'Secondaire général', tag: '6e à Tle', short: "Du collège au lycée, avec les séries A, B, C et D pour préparer l'avenir.",
    long: "Le secondaire général mène de la 6e à la Terminale. Les élèves de lycée choisissent leur série (A, B, C ou D) selon leur projet d'études.",
    levelsTitle: 'Classes', levels: ['6e', '5e', '4e', '3e', '2nde', '1ère', 'Terminale (séries A, B, C, D)'], hours: '7h00–12h00 · 14h30–17h00', tone: 'from-navy-600 to-navy-800', feeOrder: 'SECONDAIRE_GENERAL', admin: ADMIN_SEC,
    goals: ['Séries A, B, C et D en Terminale', 'Bulletins et moyennes par période', "Préparation aux examens"] },
  { slug: 'technique', icon: Wrench, title: 'Enseignement technique', tag: '6 niveaux', short: 'Des filières tournées vers un métier, avec une solide base générale.',
    long: "L'enseignement technique forme aux métiers de la gestion, du secrétariat, de la mode et du génie civil, avec des années de formation et un cycle Seconde, Première, Terminale.",
    levelsTitle: 'Niveaux et filières', levels: ['1ère, 2ème et 3ème année (Comptabilité / Secrétariat)', 'Seconde : Comptabilité, Secrétariat, Métiers de la mode et vêtements, Génie civil', 'Première : mêmes filières', 'Terminale'], hours: '7h00–12h00 · 14h30–17h00', tone: 'from-amber-500 to-orange-600', feeOrder: 'TECHNIQUE_PROFESSIONNEL', feePrefix: 'Technique', admin: ADMIN_SEC,
    goals: ['Comptabilité et secrétariat', 'Métiers de la mode et du vêtement', 'Génie civil'] },
  { slug: 'professionnel', icon: Hammer, title: 'Formation professionnelle', tag: '3 ans · 7 métiers', short: 'Apprendre un métier avec ses mains, de la pratique dès la première année.',
    long: "La formation professionnelle dure trois ans. L'apprenti découvre, pratique et maîtrise un métier, avec des fournitures d'apprentissage adaptées à chaque filière.",
    levelsTitle: 'Métiers', levels: ['Maçonnerie', 'Couture homme et femme', 'Broderie', 'Coiffure homme et dame', 'Construction métallique', 'Tissage et tricotage', 'Joaillerie'], hours: '7h00–12h00 · 14h30–17h00', tone: 'from-emerald-500 to-teal-700', feeOrder: 'TECHNIQUE_PROFESSIONNEL', feePrefix: 'Formation pro', admin: ADMIN_SEC,
    goals: ['Formation sur 3 ans', 'Pratique dès la première année', 'Un métier pour s\'insérer'] },
];
export const orderBySlug = (s?: string) => ORDERS.find((o) => o.slug === s);

export const MISSION = "Fournir aux enfants de la communauté pionnière un enseignement de qualité, de la maternelle au secondaire, technique et professionnel.";
export const DEFAULT_VALUES = ['Excellence', 'Rigueur', 'Bienveillance', 'Respect', "Ouverture sur l'avenir"];
export const OPERATING = [
  "L'école ouvre tous les jours ouvrables, hors jours fériés, dès le lancement officiel de la rentrée.",
  "Son calendrier s'aligne scrupuleusement sur le calendrier scolaire officiel.",
  "L'année couvre neuf mois, de la mi-septembre à la fin juin.",
];
export const HOURS = [
  { label: 'Primaire et secondaire', value: '7h00–12h00 · 14h30–17h00' },
  { label: 'Maternelle', value: '8h30–11h30 · 15h00–17h00' },
];

export const KIND_LABEL: Record<string, string> = { INSCRIPTION: 'Inscription', SCOLARITE: 'Écolage', UNIFORME: 'Uniforme', FOURNITURES: 'Fournitures' };
export const KIND_ORDER = ['INSCRIPTION', 'SCOLARITE', 'UNIFORME', 'FOURNITURES'];

export const STEPS = [
  { title: 'Créer son compte', text: "Le parent se connecte avec son compte Pi, dans le Pi Browser, et renseigne son profil." },
  { title: 'Ajouter son enfant', text: "Identité de l'enfant, date de naissance et lien de parenté, une seule fois." },
  { title: 'Déposer la demande', text: "Choix de l'établissement, de l'année et du niveau, puis envoi des pièces justificatives." },
  { title: 'Validation par l\'école', text: "Le secrétariat examine le dossier, demande au besoin un complément, puis accepte l'inscription." },
  { title: 'Régler les frais', text: "Les frais sont facturés dans l'application et se règlent en Pi, avec reçu PDF." },
];
export const BEFORE_YOU_START = {
  child: ["Prénom et nom de l'enfant", 'Date de naissance', 'Sexe (facultatif)', "Votre lien avec l'enfant (parent, tuteur…)"],
  request: ["L'établissement souhaité (Za-kpota, Agondokpoé…)", "L'année scolaire", 'Le niveau demandé (maternelle, primaire, secondaire, technique ou métier)', "La classe souhaitée (facultatif) et un message pour l'école"],
  documents: [['Acte de naissance', 'à toute inscription'], ["Photo d'identité", 'à toute inscription'], ['Dernier bulletin', "si l'enfant était déjà scolarisé"], ['Carnet de vaccination', 'surtout pour la maternelle']],
};
export const PAYMENT_POINTS = [
  'Les frais sont facturés dans l\'application : inscription, écolage, uniforme, et fournitures (facultatives).',
  'Paiement en Pi depuis votre téléphone, avec un reçu PDF pour chaque règlement.',
  "Vous pouvez payer en plusieurs fois : chaque versement réduit le solde restant.",
  'Remises et moratoires (délais de paiement) : accordés uniquement par la direction, jamais automatiquement.',
  "Vous suivez à tout moment le compte de votre enfant : facturé, payé, reste à payer.",
];
export const FAQ = [
  ['Puis-je inscrire plusieurs enfants ?', "Oui. Ajoutez chaque enfant à votre compte, puis déposez une demande par enfant."],
  ['Mes informations sont-elles visibles par d\'autres parents ?', "Non. Les informations d'un enfant ne sont visibles que par ses parents et par le personnel de l'école concerné."],
  ['Que se passe-t-il si un document manque ?', "Le secrétariat vous le signale dans l'application ; vous pouvez compléter votre dossier sans tout recommencer."],
  ['Comment parler à un enseignant ?', "Depuis l'onglet Messages de votre espace : vous écrivez à la direction ou aux enseignants de la classe de votre enfant."],
  ['Puis-je payer sans internet ?', "Non, le paiement en Pi se fait depuis l'application. Vous pouvez toutefois régler à la caisse de l'école, où la comptabilité enregistre le versement."],
];

export const MEDIA_CATEGORIES: [string, string][] = [['SALLES', 'Salles de classe'], ['INFRASTRUCTURES', 'Infrastructures'], ['PEDAGOGIE', 'Activités pédagogiques'], ['CULTURE', 'Activités culturelles'], ['SPORT', 'Activités sportives'], ['CEREMONIES', 'Cérémonies'], ['EVENEMENTS', 'Événements scolaires'], ['PRESENTATION', 'Vidéos de présentation'], ['PORTES_OUVERTES', 'Journées portes ouvertes'], ['AUTRE', 'Autres']];
