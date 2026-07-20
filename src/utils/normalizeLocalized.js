import { SUPPORTED_LANGUAGES, toLocalizedValue } from "./localizedFields.js";

function parseMaybeJson(value) {
  if (typeof value !== "string") {
    return value;
  }

  const trimmed = value.trim();
  if (!trimmed.startsWith("{")) {
    return value;
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    return value;
  }
}

function getExistingValue(existingDocument, field) {
  if (!existingDocument) {
    return undefined;
  }

  return field.split(".").reduce((value, key) => value?.[key], existingDocument);
}

function setNestedValue(target, field, value) {
  const keys = field.split(".");
  const lastKey = keys.pop();
  const parent = keys.reduce((object, key) => {
    object[key] = object[key] || {};
    return object[key];
  }, target);

  parent[lastKey] = value;
}

function normalizeField(body, field, existingDocument) {
  const rawValue = parseMaybeJson(body[field]);
  const dottedValue = SUPPORTED_LANGUAGES.reduce((result, language) => {
    const key = `${field}.${language}`;
    if (body[key] !== undefined) {
      result[language] = body[key];
      delete body[key];
    }

    return result;
  }, {});

  const hasRawValue = body[field] !== undefined;
  const hasDottedValue = Object.keys(dottedValue).length > 0;

  if (!hasRawValue && !hasDottedValue) {
    return;
  }

  const existingValue = toLocalizedValue(getExistingValue(existingDocument, field));
  const nextValue =
    rawValue && typeof rawValue === "object" && !Array.isArray(rawValue)
      ? { ...existingValue, ...rawValue, ...dottedValue }
      : { ...existingValue, ...toLocalizedValue(rawValue), ...dottedValue };

  setNestedValue(body, field, nextValue);
}

function normalizeLocalizedArray(values, nestedFields = []) {
  if (!Array.isArray(values)) {
    return values;
  }

  return values.map((item) => {
    const parsedItem = parseMaybeJson(item);
    if (nestedFields.length === 0) {
      return toLocalizedValue(parsedItem);
    }

    const normalizedItem = { ...parsedItem };
    for (const field of nestedFields) {
      if (normalizedItem[field] !== undefined) {
        normalizedItem[field] = toLocalizedValue(parseMaybeJson(normalizedItem[field]));
      }
    }

    return normalizedItem;
  });
}

export function normalizeLocalizedBody(body, fields, existingDocument = null) {
  const normalizedBody = { ...body };

  for (const field of fields) {
    normalizeField(normalizedBody, field, existingDocument);
  }

  if (normalizedBody.ingredients !== undefined) {
    normalizedBody.ingredients = normalizeLocalizedArray(
      parseMaybeJson(normalizedBody.ingredients)
    );
  }

  if (normalizedBody.sizes !== undefined) {
    normalizedBody.sizes = normalizeLocalizedArray(
      parseMaybeJson(normalizedBody.sizes),
      ["size"]
    );
  }

  if (normalizedBody.addons !== undefined) {
    normalizedBody.addons = normalizeLocalizedArray(
      parseMaybeJson(normalizedBody.addons),
      ["name"]
    );
  }

  return normalizedBody;
}

