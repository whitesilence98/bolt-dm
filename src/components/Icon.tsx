import React from "react";

interface Props {
  name: string;
  className?: string;
}

/** Material Symbols (Outlined) glyph, bundled locally. */
export const Icon: React.FC<Props> = ({ name, className = "" }) => (
  <span className={`material-symbols-outlined ${className}`} aria-hidden="true">
    {name}
  </span>
);
