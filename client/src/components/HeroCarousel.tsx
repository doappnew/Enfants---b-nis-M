import { useEffect, useState } from 'react';

/** Diaporama en fondu enchaîné : l'image sort, la suivante apparaît au même endroit (aucun défilement latéral). */
const SLIDES: { src: string; pos: string; alt: string }[] = [
  { src: '/brand/slides/s1.webp', pos: '30% 40%', alt: "Élèves souriants devant le bâtiment de l'école" },
  { src: '/brand/slides/s2.webp', pos: '50% 35%', alt: 'Enfants en toges jaunes lors d\'une cérémonie' },
  { src: '/brand/slides/s3.webp', pos: '50% 22%', alt: 'Deux lycéens souriants avec leur sac et leur ordinateur' },
  { src: '/brand/slides/s4.webp', pos: '50% 62%', alt: 'Livres, toque et diplôme devant un bâtiment moderne' },
  { src: '/brand/slides/s5.webp', pos: '50% 24%', alt: 'Enseignante écrivant au tableau' },
  { src: '/brand/slides/s6.webp', pos: '50% 22%', alt: "Enseignant et élève devant un tableau de calcul" },
  { src: '/brand/slides/s7.webp', pos: '50% 40%', alt: 'Élèves en salle informatique' },
];
const EVERY_MS = 6000;

export default function HeroCarousel() {
  const [i, setI] = useState(0);
  useEffect(() => { const id = window.setInterval(() => setI((n) => (n + 1) % SLIDES.length), EVERY_MS); return () => window.clearInterval(id); }, []);
  useEffect(() => { const n = new Image(); n.src = SLIDES[(i + 1) % SLIDES.length].src; }, [i]);
  return (
    <div className="absolute inset-0" role="group" aria-roledescription="carrousel" aria-label="Photos de l'école">
      {SLIDES.map((s, k) => (
        <img key={s.src} src={s.src} alt={k === i ? s.alt : ''} aria-hidden={k !== i} style={{ objectPosition: s.pos }}
          loading={k === 0 ? 'eager' : 'lazy'} fetchPriority={k === 0 ? 'high' : 'auto'}
          className={`fade-left absolute inset-0 h-full w-full object-cover transition-opacity duration-[1600ms] ease-in-out lg:left-auto lg:right-0 lg:w-[68%] ${k === i ? 'kenburns opacity-100' : 'opacity-0'}`} />
      ))}
      <div className="absolute inset-x-0 bottom-5 flex justify-center gap-2 lg:justify-end lg:pr-10">
        {SLIDES.map((s, k) => <button key={s.src} onClick={() => setI(k)} aria-label={`Photo ${k + 1}`} aria-current={k === i} className={`h-2 rounded-full transition-all ${k === i ? 'w-8 bg-gold-400' : 'w-2 bg-white/50 hover:bg-white/80'}`} />)}
      </div>
    </div>
  );
}
