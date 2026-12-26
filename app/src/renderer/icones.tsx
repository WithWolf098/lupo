import type { SVGProps } from 'react';

const base = (d: React.ReactNode) =>
  function Icone(p: SVGProps<SVGSVGElement>) {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
        {...p}
      >
        {d}
      </svg>
    );
  };

export const IAppareil = base(
  <>
    <path d="M4 7.5h3l1.6-2.5h6.8L17 7.5h3a1 1 0 0 1 1 1V18a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8.5a1 1 0 0 1 1-1z" />
    <circle cx="12" cy="13" r="3.5" />
  </>,
);
export const ITelecharger = base(
  <>
    <path d="M12 3v12M7 10l5 5 5-5" />
    <path d="M5 19h14" />
  </>,
);
export const ICurseur = base(<path d="M5 3.5 18.5 10l-6 1.8-2.4 6.2z" />);
export const IDeplacer = base(
  <>
    <path d="M12 3v18M3 12h18" />
    <path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
  </>,
);
export const ITourner = base(
  <>
    <path d="M20 12a8 8 0 1 1-2.3-5.6" />
    <path d="M20 4v4.5h-4.5" />
    <circle cx="12" cy="12" r="2" />
  </>,
);
export const IEchelle = base(
  <>
    <rect x="3.5" y="10.5" width="10" height="10" rx="1.5" />
    <path d="M10 4h10v10" strokeDasharray="2.2 2.2" />
    <path d="m13 11 7-7M15.5 4H20v4.5" />
  </>,
);
export const ICube = base(
  <>
    <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
    <path d="M3.5 7 12 11.5 20.5 7M12 11.5v10" />
  </>,
);
export const IManette = base(
  <>
    <path d="M7 7h10a4.5 4.5 0 0 1 4.4 5.5l-.9 4A2.6 2.6 0 0 1 16 17.8L14.6 16H9.4L8 17.8a2.6 2.6 0 0 1-4.5-1.3l-.9-4A4.5 4.5 0 0 1 7 7z" />
    <path d="M8 10.2v3.2M6.4 11.8h3.2" />
    <circle cx="15.6" cy="10.8" r=".6" fill="currentColor" />
    <circle cx="17.4" cy="12.8" r=".6" fill="currentColor" />
  </>,
);
export const IFichiers = base(
  <>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
  </>,
);
export const IBibli = base(
  <>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
  </>,
);
export const IReglages = base(
  <>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </>,
);
export const IAlerte = base(
  <>
    <path d="M12 3.5 21.5 20h-19z" />
    <path d="M12 10v5M12 17.6v.1" />
  </>,
);
export const ILivre = base(
  <>
    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
    <path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5M8.5 7.5h7M8.5 11h5" />
  </>,
);
export const IAgrandir = base(<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />);
export const IReduire = base(<path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7" />);
export const IEpingle = base(<path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8" />);
/** Mode Focus : un grand chat et des cartes. */
export const IFocus = base(
  <>
    <rect x="3" y="4" width="11" height="16" rx="2" />
    <rect x="17" y="4" width="4" height="4" rx="1" />
    <rect x="17" y="10" width="4" height="4" rx="1" />
    <rect x="17" y="16" width="4" height="4" rx="1" />
  </>,
);
export const IPlus = base(<path d="M12 5v14M5 12h14" />);
export const ITrombone = base(<path d="m21 11.5-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8l8.6-8.6a3.7 3.7 0 0 1 5.2 5.2l-8.6 8.6a1.8 1.8 0 0 1-2.6-2.6l8-8" />);
export const IFleche = base(<path d="M12 19V5M5 12l7-7 7 7" />);
export const IStop = base(<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none" />);
export const ITerminal = base(
  <>
    <path d="m5 8 4 4-4 4" />
    <path d="M12 16h7" />
  </>,
);
export const ISync = base(
  <>
    <path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" />
    <path d="M3 12a9 9 0 0 1 15.5-6.2L21 8" />
    <path d="M21 3v5h-5M3 21v-5h5" />
  </>,
);
export const IDossier = base(<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />);
export const IChevron = base(<path d="m9 6 6 6-6 6" />);
export const IX = base(<path d="M6 6l12 12M18 6 6 18" />);
export const IBulle = base(<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />);
export const IAccueil = base(
  <>
    <path d="M4 11 12 4l8 7" />
    <path d="M6 10v9h12v-9" />
  </>,
);
export const IImport = base(
  <>
    <path d="M12 15V3M7 8l5-5 5 5" />
    <path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" />
  </>,
);
export const INuageEnvoi = base(
  <>
    <path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 9.5" />
    <path d="M12 20v-8M8.8 15 12 11.8l3.2 3.2" />
  </>,
);
export const IOutil = base(<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />);
export const ICrayon = base(
  <>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
  </>,
);
export const IOeil = base(
  <>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </>,
);
export const ILoupe = base(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </>,
);
export const IGlobe = base(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
  </>,
);
export const ICoche = base(<path d="m5 12 5 5L20 7" />);
export const IAmpoule = base(
  <>
    <path d="M9 18h6M10 21h4" />
    <path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z" />
  </>,
);
export const IEtoile = base(<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" />);
export const IEtincelle = base(<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" strokeWidth="2.2" />);
export const ICode = base(
  <>
    <path d="m8 7-5 5 5 5" />
    <path d="m16 7 5 5-5 5" />
  </>,
);
export const IGrille = base(
  <>
    <rect x="3" y="3" width="8" height="8" rx="2" />
    <rect x="13" y="3" width="8" height="8" rx="2" />
    <rect x="3" y="13" width="8" height="8" rx="2" />
    <rect x="13" y="13" width="8" height="8" rx="2" />
  </>,
);
export const ICible = base(
  <>
    <circle cx="12" cy="12" r="7.5" />
    <circle cx="12" cy="12" r="2" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
  </>,
);
export const IFilDeFer = base(
  <>
    <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
    <path d="M3.5 7 20.5 17M20.5 7 3.5 17M12 2.5v19" strokeWidth="1.1" />
  </>,
);
export const ISol = base(
  <>
    <path d="M2 16h20M4 12h16M7 8h10" />
    <path d="M8 20 10 8M16 20l-2-12" strokeWidth="1.1" />
  </>,
);
export const ILecture = base(<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none" />);
export const IPause = base(
  <>
    <rect x="6.5" y="5.5" width="3.8" height="13" rx="1" fill="currentColor" stroke="none" />
    <rect x="13.7" y="5.5" width="3.8" height="13" rx="1" fill="currentColor" stroke="none" />
  </>,
);
export const IExterne = base(
  <>
    <path d="M14 4h6v6" />
    <path d="M20 4 11 13" />
    <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
  </>,
);
export const ICarte = base(
  <>
    <circle cx="12" cy="12" r="2.8" />
    <circle cx="4.5" cy="5.5" r="1.9" />
    <circle cx="19.5" cy="5.5" r="1.9" />
    <circle cx="4.5" cy="18.5" r="1.9" />
    <circle cx="19.5" cy="18.5" r="1.9" />
    <path d="M9.9 10.2 6 7M14.1 10.2 18 7M9.9 13.8 6 17M14.1 13.8 18 17" />
  </>,
);
export const INote = base(
  <>
    <path d="M6 3h9l4 4v14H6z" />
    <path d="M15 3v4h4M9 12h7M9 16h5" />
  </>,
);
export const IHistorique = base(
  <>
    <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6" />
    <path d="M3 4v4h4" />
    <path d="M12 7.5V12l3 2" />
  </>,
);
export const IPlume = base(
  <>
    <path d="M20.2 3.8a5.5 5.5 0 0 0-7.8 0L5 11.2V19h7.8l7.4-7.4a5.5 5.5 0 0 0 0-7.8z" />
    <path d="M16 8 2 22M17.5 15H9" />
  </>,
);
export const IRestaurer = base(
  <>
    <path d="M3 12a9 9 0 1 0 2.7-6.4L3 8.2" />
    <path d="M3 3v5.2h5.2" />
  </>,
);
export const ICorbeille = base(
  <>
    <path d="M4 7h16M9.5 7V4.5h5V7" />
    <path d="M6 7l1 13h10l1-13" />
  </>,
);
export const IRetour = base(<path d="M19 12H5M11 6l-6 6 6 6" />);
export const ISon = base(
  <>
    <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
    <path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
  </>,
);
export const IImage = base(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <circle cx="9" cy="10" r="1.8" />
    <path d="m21 16-5-5-9 9" />
  </>,
);
export const IDiffuser = base(
  <>
    <circle cx="12" cy="12" r="2" />
    <path d="M8.2 15.8a5.4 5.4 0 0 1 0-7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.3 18.7a9.5 9.5 0 0 1 0-13.4M18.7 5.3a9.5 9.5 0 0 1 0 13.4" />
  </>,
);
export const IEquipe = base(
  <>
    <circle cx="9" cy="8.5" r="3" />
    <path d="M3.5 19a5.5 5.5 0 0 1 11 0" />
    <circle cx="17" cy="9.5" r="2.4" />
    <path d="M16 14.2a4.6 4.6 0 0 1 5 4.8" />
  </>,
);
export const ICopier = base(
  <>
    <rect x="8.5" y="8.5" width="12" height="12" rx="2" />
    <path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3" />
  </>,
);
export const IBoite = base(
  <>
    <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" />
    <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" />
    <path d="m7.8 5.2 8.5 4.6" />
  </>,
);
export const IMusique = base(
  <>
    <path d="M9 18V5.5l11-2V16" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="17.5" cy="16" r="2.5" />
  </>,
);
export const ITelephone = base(
  <>
    <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
    <path d="M5.8 10v4" />
  </>,
);
export const IPersonnage = base(
  <>
    <circle cx="13" cy="4.5" r="2" />
    <path d="m7 21 3-6 3 2v4M10 15l1.5-6.5L15 11l3 1M11.5 8.5 8 10l-1.5 3" />
  </>,
);
export const IListe = base(
  <>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="m4 6 1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" />
  </>,
);
export const IReglettes = base(
  <>
    <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
    <circle cx="15" cy="6" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="17" cy="18" r="2" />
  </>,
);
export const IEcran = base(
  <>
    <rect x="3" y="4" width="18" height="12" rx="2" />
    <path d="M8 20h8M12 16v4" />
  </>,
);
export const IMicro = base(
  <>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </>,
);
export const ICle = base(
  <>
    <circle cx="8" cy="15" r="4" />
    <path d="m11 12 9-9M17 6l3 3M14 9l2 2" />
  </>,
);
export const IPrise = base(<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" />);
export const IDisque = base(
  <>
    <path d="M3 13 5.5 6.5A2 2 0 0 1 7.4 5h9.2a2 2 0 0 1 1.9 1.5L21 13" />
    <rect x="3" y="13" width="18" height="6" rx="2" />
    <path d="M7 16h.01M11 16h.01" />
  </>,
);
export const ICalendrier = base(
  <>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </>,
);
export const IMegaphone = base(
  <>
    <path d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1z" />
    <path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a7.5 7.5 0 0 1 0 11" />
  </>,
);
export const ICloche = base(
  <>
    <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" />
    <path d="M10 20.5a2 2 0 0 0 4 0" />
  </>,
);
export const IClavier = base(
  <>
    <rect x="2.5" y="6" width="19" height="12" rx="2" />
    <path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10" />
  </>,
);
export const ILoupePlus = base(
  <>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-4-4M11 8v6M8 11h6" />
  </>,
);
export const IMise = base(<path d="M4 5h16v4H4zM4 15h16v4H4zM8 7h.01M8 17h.01" />);
export const ICiseaux = base(
  <>
    <circle cx="6" cy="6" r="2.6" />
    <circle cx="6" cy="18" r="2.6" />
    <path d="M8.2 7.6 20 17M8.2 16.4 20 7M13.5 12h.01" />
  </>,
);
export const IBoucle = base(
  <>
    <path d="M17 2.5l3 3-3 3" />
    <path d="M4 11.5v-1a5 5 0 0 1 5-5h11" />
    <path d="M7 21.5l-3-3 3-3" />
    <path d="M20 12.5v1a5 5 0 0 1-5 5H4" />
  </>,
);
export const IStats = base(
  <>
    <path d="M4 20h16" />
    <path d="M7 16v-4" />
    <path d="M12 16V8" />
    <path d="M17 16v-6" />
    <path d="M5 9.5 10 5l4 3 5-4" />
  </>,
);
export const IRadar = base(
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5" />
    <path d="M12 12 18.4 5.6" />
    <circle cx="15.5" cy="9.2" r="1" fill="currentColor" />
  </>,
);
