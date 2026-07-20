const ARABIC_LETTERS_PATTERN = /[\u0600-\u06FF]/;

export const detectLanguage = (text) => {
  return ARABIC_LETTERS_PATTERN.test(text) ? "ar" : "en";
};
