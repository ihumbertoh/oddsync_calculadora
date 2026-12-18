import React, { useEffect, useState } from 'react';
import { formatDecimalBR, parseFlexibleNumber } from '../utils/format';

interface DecimalInputProps {
  value: number;
  onChange: (value: number) => void;
  decimals?: number;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

/**
 * Input numérico amigável para PT-BR: aceita vírgula ou ponto durante a digitação
 * e formata com vírgula ao perder o foco.
 */
export const DecimalInput: React.FC<DecimalInputProps> = ({
  value,
  onChange,
  decimals = 2,
  placeholder = '0,00',
  className = '',
  disabled = false,
  ariaLabel,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() =>
    value > 0 ? formatDecimalBR(value, decimals) : ''
  );

  useEffect(() => {
    if (!focused) {
      setDraft(value > 0 ? formatDecimalBR(value, decimals) : '');
    }
  }, [value, decimals, focused]);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(true);
    if (value > 0) {
      setDraft(String(value).replace('.', ','));
    } else {
      setDraft('');
    }
    e.currentTarget.select();
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Remove símbolos de moeda (R$, US$, €) e espaços ao colar
    const cleaned = raw.replace(/[^0-9.,]/g, '');
    setDraft(cleaned);
    const parsed = parseFlexibleNumber(cleaned);
    onChange(parsed);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    const cleaned = pasted.replace(/[^0-9.,]/g, '');
    if (!cleaned) return;
    e.preventDefault();
    setDraft(cleaned);
    const parsed = parseFlexibleNumber(cleaned);
    onChange(parsed);
  };

  const handleBlur = () => {
    setFocused(false);
    const parsed = parseFlexibleNumber(draft);
    onChange(parsed);
    setDraft(parsed > 0 ? formatDecimalBR(parsed, decimals) : '');
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      onFocus={handleFocus}
      onChange={handleChange}
      onPaste={handlePaste}
      onBlur={handleBlur}
      placeholder={placeholder}
      disabled={disabled}
      aria-label={ariaLabel}
      className={className}
    />
  );
};
