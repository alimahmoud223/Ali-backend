const localizedFields = [
  "name",
  "description",
  "category",
  "location",
  "allergens",
  "size",
];

export function getRequestLanguage(req) {
  return req.language?.split("-")[0] === "ar" ? "ar" : "en";
}

export function shouldLocalizeResponse(req) {
  return req.query?.includeTranslations !== "true";
}

export function localizedValue(value, language = "en") {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return value;
  }

  return value[language] ?? value.en ?? value.ar ?? "";
}

export function localizeObject(source, language = "en") {
  if (!source) {
    return source;
  }

  if (source._bsontype === "ObjectId") {
    return source;
  }

  const object =
    typeof source.toObject === "function"
      ? source.toObject({ virtuals: true })
      : { ...source };

  for (const field of localizedFields) {
    if (field in object) {
      object[field] = localizedValue(object[field], language);
    }
  }

  if (Array.isArray(object.ingredients)) {
    object.ingredients = object.ingredients.map((ingredient) =>
      localizedValue(ingredient, language),
    );
  }

  if (Array.isArray(object.sizes)) {
    object.sizes = object.sizes.map((size) => localizeObject(size, language));
  }

  if (Array.isArray(object.addons)) {
    object.addons = object.addons.map((addon) =>
      localizeObject(addon, language),
    );
  }

  if (object.restaurant?.name || object.restaurant?.description) {
    object.restaurant = localizeObject(object.restaurant, language);
  }

  if (Array.isArray(object.items)) {
    object.items = object.items.map((item) => ({
      ...item,
      name: localizedValue(item.name, language),
      product:
        item.product?.name || item.product?.description
          ? localizeObject(item.product, language)
          : item.product,
    }));
  }

  return object;
}

export function localizeList(items, language = "en") {
  return items.map((item) => localizeObject(item, language));
}

export function localizedSearchFilter(field, search) {
  return {
    $or: [
      { [`${field}.en`]: { $regex: search, $options: "i" } },
      { [`${field}.ar`]: { $regex: search, $options: "i" } },
    ],
  };
}