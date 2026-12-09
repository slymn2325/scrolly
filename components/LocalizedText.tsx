import React from 'react';
import { getLangDirProps } from '@/lib/locale';

export interface LocalizedTextProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'span' | 'p' | 'div' | 'h1' | 'h2' | 'h3';
  code: string | null | undefined;
  fallbackCode?: string;
  children: React.ReactNode;
}

export default function LocalizedText({
  as: Tag = 'span',
  code,
  fallbackCode,
  children,
  ...rest
}: LocalizedTextProps) {
  const langDir = getLangDirProps(code, fallbackCode);
  return (
    <Tag {...langDir} {...rest}>
      {children}
    </Tag>
  );
}
