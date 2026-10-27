/**
 * Credit-scoring rule helpers (moved unchanged from gebeya/src/lib/utils.ts).
 */

/** "Monthly income" → "monthlyIncome" (separators removed, next letter upper-cased). */
export const toCamelCase = (str: string): string => {
  if (!str) return '';
  return str
    .replace(/[^a-zA-Z0-9]+(.)?/g, (_match, chr: string | undefined) => (chr ? chr.toUpperCase() : ''))
    .replace(/^./, (match) => match.toLowerCase());
};

/**
 * Whether a borrower value satisfies a scoring rule. Numeric values support
 * > < >= <= == != and "between" ("min-max"); other values only == and !=
 * (case-insensitive). Missing values never match.
 */
export const evaluateCondition = (
  inputValue: string | number | undefined,
  condition: string,
  ruleValue: string,
): boolean => {
  if (inputValue === undefined || inputValue === null || inputValue === '') return false;

  const numericInputValue = Number(inputValue);
  const isNumericComparison = !isNaN(numericInputValue);

  if (isNumericComparison) {
    if (condition === 'between') {
      const [minStr, maxStr] = ruleValue.split('-');
      const min = Number(minStr);
      const max = Number(maxStr);
      if (isNaN(min) || isNaN(max)) return false;
      return numericInputValue >= min && numericInputValue <= max;
    }

    const numericRuleValue = Number(ruleValue);
    if (isNaN(numericRuleValue)) return false;

    switch (condition) {
      case '>':
        return numericInputValue > numericRuleValue;
      case '<':
        return numericInputValue < numericRuleValue;
      case '>=':
        return numericInputValue >= numericRuleValue;
      case '<=':
        return numericInputValue <= numericRuleValue;
      case '==':
        return numericInputValue == numericRuleValue;
      case '!=':
        return numericInputValue != numericRuleValue;
      default:
        return false;
    }
  }
  // Fallback to string comparison for non-numeric values
  switch (condition) {
    case '==':
      return String(inputValue).toLowerCase() == ruleValue.toLowerCase();
    case '!=':
      return String(inputValue).toLowerCase() != ruleValue.toLowerCase();
    default:
      return false; // Other operators are not supported for strings
  }
};
