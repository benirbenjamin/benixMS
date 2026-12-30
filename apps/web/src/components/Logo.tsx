import type { ImgHTMLAttributes } from 'react';

export function Logo({ className = 'h-8 w-8', ...rest }: ImgHTMLAttributes<HTMLImageElement>) {
  return <img src="/logo.svg" alt="BenixMS" className={className} {...rest} />;
}
