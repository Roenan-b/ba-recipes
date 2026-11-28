/** Small hand-drawn style icons, inline SVG so nothing extra is downloaded. */
const common = { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const UpIcon = () => (
  <svg {...common} aria-hidden="true">
    <path d="M12 19V5M6 11l6-6 6 6" />
  </svg>
);
export const DownIcon = () => (
  <svg {...common} aria-hidden="true">
    <path d="M12 5v14M6 13l6 6 6-6" />
  </svg>
);
export const RemoveIcon = () => (
  <svg {...common} aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
export const PlusIcon = () => (
  <svg {...common} aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const GripIcon = () => (
  <svg {...common} aria-hidden="true">
    <circle cx="9" cy="6" r="1" fill="currentColor" />
    <circle cx="15" cy="6" r="1" fill="currentColor" />
    <circle cx="9" cy="12" r="1" fill="currentColor" />
    <circle cx="15" cy="12" r="1" fill="currentColor" />
    <circle cx="9" cy="18" r="1" fill="currentColor" />
    <circle cx="15" cy="18" r="1" fill="currentColor" />
  </svg>
);
