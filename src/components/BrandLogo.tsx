export const BRAND_LOGO_SRC = `${import.meta.env.BASE_URL}assets/aistudio/1797449382896_959a4d78.jpg`;

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP = {
  sm: 'w-8 h-8 rounded-[9px]',
  md: 'w-10 h-10 rounded-[12px]',
  lg: 'w-14 h-14 rounded-[16px]',
  xl: 'w-20 h-20 rounded-[22px]',
};

export function BrandLogo({ size = 'md', className = '' }: BrandLogoProps) {
  return (
    <div
      className={`${SIZE_MAP[size]} relative overflow-hidden shrink-0 bg-navy-950 border border-gold-500/50 shadow-[0_0_16px_rgba(201,162,63,0.16)] ${className}`}
    >
      <img
        src={BRAND_LOGO_SRC}
        alt="شعار دفتر الديون الذكي"
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover scale-[1.32]"
      />
    </div>
  );
}
