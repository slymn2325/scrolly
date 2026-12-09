'use client';

import React from 'react';

type CompactActionButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  href?: undefined;
  'data-testid'?: string;
  children: React.ReactNode;
};

type CompactActionAnchorProps = React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  href: string;
  'data-testid'?: string;
  children: React.ReactNode;
};

export type CompactActionProps = CompactActionButtonProps | CompactActionAnchorProps;

const BASE_CLASS = 'cik-target-min inline-flex items-center justify-center';

export default function CompactAction(props: CompactActionProps) {
  if (typeof props.href === 'string') {
    const { className = '', children, ...rest } = props;
    return (
      <a className={`${BASE_CLASS} ${className}`.trim()} {...rest}>
        {children}
      </a>
    );
  }

  const { className = '', children, type = 'button', ...rest } = props;
  return (
    <button type={type} className={`${BASE_CLASS} ${className}`.trim()} {...rest}>
      {children}
    </button>
  );
}
