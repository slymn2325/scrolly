import React from 'react';

export interface MainLandmarkProps extends React.HTMLAttributes<HTMLElement> {
  id?: string;
  tabIndex?: number;
  children?: React.ReactNode;
}

export default function MainLandmark({
  id = 'main-content',
  tabIndex = -1,
  className = '',
  children,
  ...rest
}: MainLandmarkProps) {
  const classes = className ? `scroll-mt-20 ${className}` : 'scroll-mt-20';
  return (
    <main id={id} tabIndex={tabIndex} className={classes} {...rest}>
      {children}
    </main>
  );
}
