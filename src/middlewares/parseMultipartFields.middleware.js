export const parseMultipartFields = (fields = []) => {
  return (req, res, next) => {
    // 1. معالجة الحقول المرسلة كـ JSON Strings (مثل addons, sizes, ingredients)
    for (const field of fields) {
      let value = req.body[field];

      if (typeof value === "string" && value.trim()) {
        // تنظيف النص لو مبعوت بعلامات تنصيص زيادة في الأطراف بسبب الـ FormData أو الـ Postman
        if (value.startsWith('"') && value.endsWith('"')) {
          value = value.slice(1, -1);
        }

        try {
          req.body[field] = JSON.parse(value);
        } catch (err) {
          // حماية للسيرفر: لو الـ JSON بايز، بنخليه Array فاضية عشان الموديل يقبله وميعملش كراش
          req.body[field] = [];
        }
      }
    }

    // 2. معالجة حقول الـ Boolean وتنظيفها من أي علامات تنصيص زيادة
    const booleanFields = [
      "isAvailable",
      "fastingFriendly",
      "diabetesFriendly",
      "glutenFree",
      "vegan"
    ];

    booleanFields.forEach((field) => {
      let value = req.body[field];

      if (value !== undefined) {
        if (typeof value === "string") {
          // إزالة علامات التنصيص المحيطة بالـ string لو وجدت (تحويل "true" إلى true)
          let cleanValue = value.trim().replace(/^["']|["']$/g, "");

          if (cleanValue === "true") {
            req.body[field] = true;
          } else if (cleanValue === "false") {
            req.body[field] = false;
          }
        }
      }
    });

    next();
  };
};