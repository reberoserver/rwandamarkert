import { memo, useState } from 'react';
import { Package } from 'lucide-react';

interface ProductVisualProps {
  src?: string;
  alt: string;
  brand: string;
  modelCode?: string;
  lazy?: boolean;
  className?: string;
}

export const ProductVisual = memo(function ProductVisual({
  src,
  alt,
  brand,
  modelCode,
  lazy = false,
  className = '',
}: ProductVisualProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#f7f8f8] text-slate-500 p-6 select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        <Package className="w-8 h-8 text-slate-400 mb-2" strokeWidth={1.5} />
        <span className="text-xs font-medium tracking-wide uppercase text-slate-500">
          {brand}
        </span>
        {modelCode ? (
          <span className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
            {modelCode}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      width={640}
      height={480}
      loading={lazy ? 'lazy' : undefined}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`w-full h-full object-cover ${className}`}
    />
  );
});
