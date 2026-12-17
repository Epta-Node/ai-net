import React from 'react';

export interface FormErrorProps {
  id: string;
  message?: string;
  className?: string;
  style?: React.CSSProperties;
}

export function FormError({ id, message, className, style }: FormErrorProps) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className={className} style={style}>
      {message}
    </p>
  );
}

export default FormError;
