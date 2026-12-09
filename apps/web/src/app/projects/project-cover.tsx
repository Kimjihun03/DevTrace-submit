'use client';

import Image from 'next/image';
import { useState } from 'react';

export function ProjectCover({ src, className, alt = '', label }: {
  src?: string; className?: string; alt?: string; label?: string;
}) {
  const [failed, setFailed] = useState<string>();
  const available = Boolean(src && failed !== src);
  return <div className={`project-cover ${className ?? ''}`} data-cover={available ? 'image' : 'default'}>
    {available && src ? <Image src={src} alt={alt} fill unoptimized onError={() => setFailed(src)} />
      : label && <span>{label}</span>}
  </div>;
}
