import { useEffect, useState } from 'react';
import { loadFont } from './fonts.ts';

export function useFontFamily(font, weight) {
  const [family, setFamily] = useState(null);
  useEffect(() => {
    let current = true;
    setFamily(null);
    loadFont(font, weight).then(
      (face) => { if (current) setFamily(face.family); },
      () => { if (current) setFamily('Arial'); }
    );
    return () => { current = false; };
  }, [font, weight]);
  return family;
}
