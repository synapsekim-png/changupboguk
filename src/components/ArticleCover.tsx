import { useEffect, useState } from 'react';
import { Newspaper } from 'lucide-react';
import studioBackdrop from '../assets/images/changupboguk_studio_backdrop_1794619221471.jpg';

export function ArticleCover({
  src,
  alt,
  className = '',
}: {
  src?: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br from-[#0F2447] via-[#1C407D] to-[#0A162B] flex items-center justify-center ${className}`}
      >
        <img
          src={studioBackdrop}
          alt={alt}
          className="absolute inset-0 w-full h-full object-cover opacity-50"
          referrerPolicy="no-referrer"
        />
        <Newspaper className="relative z-10 w-6 h-6 text-slate-200/80" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-slate-100 ${className}`}
    />
  );
}
