// Icônes de l'éditeur d'images (même trait que icones.tsx).
import type { SVGProps } from 'react';

const base = (d: React.ReactNode) =>
  function Icone(p: SVGProps<SVGSVGElement>) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden {...p}>
        {d}
      </svg>
    );
  };

export const ISelection = base(<path d="M5 3.5l13 7.2-5.6 1.6 3.4 6.2-2.4 1.3-3.4-6.2L5.8 18z" />);
export const IMain = base(
  <path d="M8 11V5.5a1.5 1.5 0 0 1 3 0V10m0-5.5V4a1.5 1.5 0 0 1 3 0v6m0-4.5a1.5 1.5 0 0 1 3 0V12m0-3a1.5 1.5 0 0 1 3 0v5.5a6.5 6.5 0 0 1-6.5 6.5h-1.2a6 6 0 0 1-4.6-2.2L5 15.4a1.6 1.6 0 0 1 2.4-2.1L8 14" />,
);
export const ITexte = base(<path d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6" />);
export const IRectangle = base(<rect x="4" y="6" width="16" height="12" rx="2.5" />);
export const IEllipse = base(<ellipse cx="12" cy="12" rx="8.5" ry="6.5" />);
export const IPolygone = base(<path d="M12 3.5l8 5.8-3 9.2H7l-3-9.2z" />);
export const IEtoileForme = base(<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z" />);
export const IPinceau = base(
  <>
    <path d="M18.5 3.5l2 2-9 9-2-2z" />
    <path d="M9.5 12.5c-2 0-3.5 1.4-3.5 3.3 0 1.6-1 2.6-2.5 2.7 1 1.2 2.6 2 4.4 2 2.7 0 4.1-2 4.1-4z" />
  </>,
);
export const IGomme = base(
  <>
    <path d="M8.5 20.5h11" />
    <path d="M4.6 14.6l9.9-9.9a2 2 0 0 1 2.8 0l2 2a2 2 0 0 1 0 2.8L11.4 17.4 8.5 20.5H7.3a2 2 0 0 1-1.4-.6l-1.3-1.3a2.8 2.8 0 0 1 0-4z" />
    <path d="M9 10.2l5 5" />
  </>,
);
export const IBaguette = base(
  <>
    <path d="M4 20L15 9" />
    <path d="M15 4v2M15 12v2M20 9h-2M12 9h-2M18.5 5.5l-1.4 1.4M18.5 12.5l-1.4-1.4M11.5 5.5l1.4 1.4" />
  </>,
);
export const IPipette = base(
  <>
    <path d="M14.5 6.5l3 3" />
    <path d="M16.5 3.6a2 2 0 0 1 2.8 0l1.1 1.1a2 2 0 0 1 0 2.8L17.8 10l-3.8-3.8z" />
    <path d="M15.5 8.5L7 17l-3 1 1-3 8.5-8.5" />
  </>,
);
export const IRecadrer = base(<path d="M6.5 2.5v14a1 1 0 0 0 1 1h14M2.5 6.5h14a1 1 0 0 1 1 1v14" />);
export const IAnnuler = base(<path d="M9 7L4.5 11.5 9 16M5 11.5h9.5a5 5 0 0 1 0 10H11" />);
export const IRetablir = base(<path d="M15 7l4.5 4.5L15 16M19 11.5H9.5a5 5 0 0 0 0 10H13" />);
export const ICadenas = base(
  <>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </>,
);
export const ICadenasOuvert = base(
  <>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 7.7-1.5" />
  </>,
);
export const IOeilBarre = base(
  <>
    <path d="M3 3l18 18" />
    <path d="M10.6 5.6A10 10 0 0 1 12 5.5c5 0 8.5 4.5 9.5 6.5a14 14 0 0 1-3 3.8M6.6 6.6C4.4 8 3 10.3 2.5 12c1 2 4.5 6.5 9.5 6.5a9.5 9.5 0 0 0 4.6-1.2" />
    <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
  </>,
);
export const ICalques = base(
  <>
    <path d="M12 3.5l9 4.5-9 4.5-9-4.5z" />
    <path d="M3 12l9 4.5 9-4.5M3 16l9 4.5 9-4.5" />
  </>,
);
export const IAlignG = base(<path d="M4 3v18M8 7h10v4H8zM8 13h6v4H8z" />);
export const IAlignCH = base(<path d="M12 3v18M6 7h12v4H6zM8 13h8v4H8z" />);
export const IAlignD = base(<path d="M20 3v18M6 7h10v4H6zM10 13h6v4h-6z" />);
export const IAlignH = base(<path d="M3 4h18M7 8v10h4V8zM13 8v6h4V8z" />);
export const IAlignCV = base(<path d="M3 12h18M7 6v12h4V6zM13 8v8h4V8z" />);
export const IAlignB = base(<path d="M3 20h18M7 6v10h4V6zM13 10v6h4v-6z" />);
export const IDistH = base(<path d="M4 4v16M20 4v16M9 8h6v8H9z" />);
export const IDistV = base(<path d="M4 4h16M4 20h16M8 9h8v6H8z" />);
export const IGrouper = base(
  <>
    <rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 2.5" />
    <rect x="7" y="7" width="6" height="6" rx="1" />
    <rect x="11" y="11" width="6" height="6" rx="1" />
  </>,
);
export const IMasque = base(
  <>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" opacity="0.5" />
  </>,
);
export const IDupliquer = base(
  <>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8" />
  </>,
);
export const IPixels = base(<path d="M4 4h5v5H4zM9 9h5v5H9zM14 4h5v5h-5zM4 14h5v5H4zM14 14h5v5h-5z" />);
export const ISlice = base(
  <>
    <rect x="3.5" y="3.5" width="17" height="17" rx="2" />
    <path d="M9 3.5v17M15 3.5v17M3.5 9h17M3.5 15h17" strokeDasharray="2 2" />
  </>,
);
export const IRepeter = base(<path d="M3.5 3.5h7v7h-7zM13.5 3.5h7v7h-7zM3.5 13.5h7v7h-7zM13.5 13.5h7v7h-7z" />);
export const ILisible = base(
  <>
    <rect x="3" y="4" width="12" height="12" rx="2" />
    <rect x="16" y="14" width="5" height="5" rx="1" />
  </>,
);
export const IFond = base(
  <>
    <path d="M4 20c2-6 6-9 12-11" />
    <circle cx="16" cy="7" r="3.5" />
    <path d="M3 3l3 3M21 21l-3-3" />
  </>,
);
