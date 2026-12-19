const PRODUCT_HEADERS = ["id", "name", "category", "price", "description", "tag", "imagePreview", "imageUrl", "imageFileId", "imageFolderId", "createdAt", "images", "publicId"];
const SESSION_TTL_SECONDS = 21600;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_PRODUCT_IMAGES = 15;
const MAX_DESCRIPTION_CHARS = 1000;
const DEFAULT_SPREADSHEET_ID = "";
const DEFAULT_DRIVE_FOLDER_ID = "";

function doGet(e) {
  const action = e && e.parameter ? e.parameter.action : "";
  const callback = validJsonpCallback_(e && e.parameter ? e.parameter.callback : "");
  if (action === "result" && callback) {
    const requestId = String(e.parameter.requestId || "");
    const key = "result_" + requestId;
    const cached = CacheService.getScriptCache().get(key);
    if (cached) CacheService.getScriptCache().remove(key);
    return jsonpOutput_(callback, cached ? JSON.parse(cached) : { pending: true });
  }
  if (action === "version") {
    try {
      const result = { ok: true, version: getCatalogVersion_(), settings: getPublicSettings_() };
      return callback ? jsonpOutput_(callback, result) : jsonOutput(result);
    } catch (error) {
      console.error("Could not read the public catalog version: " + error.message);
      const result = { ok: false, error: "No se pudo comprobar si hay productos nuevos." };
      return callback ? jsonpOutput_(callback, result) : jsonOutput(result);
    }
  }
  if (action !== "products") return jsonOutput({ ok: true, service: "Kamari Shop API" });
  try {
    const result = {
      ok: true,
      version: getCatalogVersion_(),
      products: readProducts(),
      settings: getPublicSettings_()
    };
    return callback ? jsonpOutput_(callback, result) : jsonOutput(result);
  } catch (error) {
    console.error("Could not read the public catalog: " + error.message);
    const result = { ok: false, error: "No se pudo cargar el catálogo." };
    return callback ? jsonpOutput_(callback, result) : jsonOutput(result);
  }
}

function getCatalogVersion_() {
  const properties = PropertiesService.getScriptProperties();
  const current = properties.getProperty("CATALOG_VERSION");
  if (current !== null) return Number(current) || 0;
  const sheet = getProductsSheet_();
  const initial = Math.max(0, sheet.getLastRow() - 1);
  properties.setProperty("CATALOG_VERSION", String(initial));
  return initial;
}

function bumpCatalogVersion_() {
  const properties = PropertiesService.getScriptProperties();
  const next = getCatalogVersion_() + 1;
  properties.setProperty("CATALOG_VERSION", String(next));
  return next;
}

function doPost(e) {
  let request;
  try {
    request = JSON.parse(e.postData.contents);
  } catch (error) {
    return jsonOutput({ ok: false, error: "La solicitud no tiene un formato válido." });
  }
  let result;
  try {
    switch (request.action) {
      case "login":
        result = login_(request.email, request.password);
        break;
      case "adminProducts":
        requireSession_(request.token);
        result = { ok: true, products: readProducts() };
        break;
      case "addProduct":
        requireSession_(request.token);
        result = addProduct_(request.product);
        break;
      case "createProduct":
        requireSession_(request.token);
        result = createProduct_(request.product);
        break;
      case "addProductImage":
        requireSession_(request.token);
        result = addProductImage_(request.productId, request.imageDataUrl);
        break;
      case "deleteProduct":
        requireSession_(request.token);
        result = deleteProduct_(request.id);
        break;
      case "updateProduct":
        requireSession_(request.token);
        result = updateProduct_(request.id, request.product);
        break;
      case "deleteProductImage":
        requireSession_(request.token);
        result = deleteProductImage_(request.productId, request.imageUrl);
        break;
      case "getSettings":
        requireSession_(request.token);
        result = { ok: true, settings: getPublicSettings_() };
        break;
      case "saveSettings":
        requireSession_(request.token);
        result = saveSettings_(request.settings);
        break;
      case "logout":
        CacheService.getScriptCache().remove("session_" + String(request.token || ""));
        result = { ok: true };
        break;
      default:
        result = { ok: false, error: "Acción no reconocida." };
    }
  } catch (error) {
    console.error("Request failed: " + error.message);
    result = { ok: false, error: error.message || "No se pudo completar la solicitud." };
  }
  const requestId = String(request.requestId || "");
  if (!/^[a-zA-Z0-9_-]{20,100}$/.test(requestId)) return jsonOutput({ ok: false, error: "Falta el identificador de solicitud." });
  CacheService.getScriptCache().put("result_" + requestId, JSON.stringify(result), 300);
  return jsonOutput({ ok: true, accepted: true });
}

function setupStore() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty("SPREADSHEET_ID") || DEFAULT_SPREADSHEET_ID;
  properties.setProperty("SPREADSHEET_ID", spreadsheetId);
  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  let sheet = spreadsheet.getSheetByName("Productos");
  if (!sheet) sheet = spreadsheet.insertSheet("Productos");
  ensureProductSchema_(sheet);
  let folderId = properties.getProperty("DRIVE_FOLDER_ID");
  if (!folderId) {
    folderId = DEFAULT_DRIVE_FOLDER_ID;
    properties.setProperty("DRIVE_FOLDER_ID", folderId);
  }
  if (properties.getProperty("SUPPORT_EMAIL") === null) properties.setProperty("SUPPORT_EMAIL", "");
  if (!properties.getProperty("PAYMENT_METHODS")) properties.setProperty("PAYMENT_METHODS", JSON.stringify(["Efectivo", "Transferencia"]));
  if (properties.getProperty("CATALOG_VERSION") === null) {
    properties.setProperty("CATALOG_VERSION", String(Math.max(0, sheet.getLastRow() - 1)));
  }
  console.log("Store ready. Spreadsheet: " + spreadsheetId + " | Image folder: " + folderId);
}

function setInitialAdminPassword() {
  const properties = PropertiesService.getScriptProperties();
  const email = String(properties.getProperty("ADMIN_EMAIL") || "").trim().toLowerCase();
  const password = properties.getProperty("ADMIN_PASSWORD");
  if (!email || !password || password.length < 12) {
    throw new Error("Agrega ADMIN_EMAIL y una ADMIN_PASSWORD de al menos 12 caracteres en las propiedades del script.");
  }
  const salt = Utilities.getUuid() + Utilities.getUuid();
  properties.setProperties({
    ADMIN_EMAIL: email,
    ADMIN_PASSWORD_SALT: salt,
    ADMIN_PASSWORD_HASH: sha256_(salt + "|" + password)
  });
  properties.deleteProperty("ADMIN_PASSWORD");
  console.log("Admin password initialized. The temporary ADMIN_PASSWORD property was removed.");
}

function login_(email, password) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  const attemptKey = "login_attempts_" + sha256_(normalizedEmail).slice(0, 32);
  const attempts = Number(cache.get(attemptKey) || 0);
  if (attempts >= 5) throw new Error("Demasiados intentos. Espera 15 minutos antes de volver a probar.");
  const properties = PropertiesService.getScriptProperties();
  const expectedEmail = String(properties.getProperty("ADMIN_EMAIL") || "").trim().toLowerCase();
  const salt = properties.getProperty("ADMIN_PASSWORD_SALT");
  const expectedHash = properties.getProperty("ADMIN_PASSWORD_HASH");
  if (!salt || !expectedHash) throw new Error("El acceso administrativo aún no está configurado.");
  if (normalizedEmail !== expectedEmail || sha256_(salt + "|" + String(password || "")) !== expectedHash) {
    cache.put(attemptKey, String(attempts + 1), 900);
    throw new Error("Correo o contraseña incorrectos.");
  }
  cache.remove(attemptKey);
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put("session_" + token, normalizedEmail, SESSION_TTL_SECONDS);
  return { ok: true, token: token };
}

function requireSession_(token) {
  const normalizedToken = String(token || "");
  const email = CacheService.getScriptCache().get("session_" + normalizedToken);
  if (!email) throw new Error("La sesión expiró. Inicia sesión de nuevo.");
  return email;
}

function parseImagesCell_(value) {
  const raw = String(value || "").trim();
  if (!raw) return [];
  if (raw.charAt(0) === "[") {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map(function (item) {
          if (typeof item === "string") return item.trim();
          return String((item && (item.url || item.imageUrl)) || "").trim();
        }).filter(Boolean);
      }
    } catch (error) {
      // fall through to pipe format
    }
  }
  return raw.split("|").map(function (part) { return part.trim(); }).filter(Boolean);
}

function readProducts() {
  const sheet = getProductsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const rows = sheet.getRange(2, 1, lastRow - 1, PRODUCT_HEADERS.length).getValues();
  return rows.filter(function (row) { return row[0]; }).map(function (row) {
    const imageUrls = parseImagesCell_(row[11]);
    const primaryImage = imageUrls[0] || (row[8] ? driveImageUrl_(row[8]) : String(row[7] || ""));
    const images = imageUrls.length ? imageUrls : (primaryImage ? [primaryImage] : []);
    const createdAt = row[10] instanceof Date ? row[10].getTime() : new Date(row[10]).getTime();
    const isNew = Number.isFinite(createdAt) && Date.now() - createdAt < 24 * 60 * 60 * 1000;
    return {
      id: String(row[0]),
      name: String(row[1]),
      category: String(row[2]),
      price: Number(row[3]) || 0,
      description: String(row[4]),
      tag: isNew ? "Nuevo" : "",
      image: primaryImage,
      images: images,
      imageFileId: String(row[8] || ""),
      publicId: String(row[12] || "")
    };
  });
}

function createProduct_(product) {
  if (!product || !String(product.name || "").trim() || !String(product.category || "").trim()) {
    throw new Error("El nombre y la categoría son obligatorios.");
  }
  const price = Number(product.price);
  if (!Number.isFinite(price) || price < 0) throw new Error("El precio debe ser un número válido mayor o igual a cero.");

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let productFolder;
  try {
    const id = Utilities.getUuid();
    const publicId = nextPublicId_();
    const productName = String(product.name).trim().slice(0, 80);
    productFolder = getProductFolder_(productName, id);
    const sheet = getProductsSheet_();
    sheet.appendRow([
      id,
      productName,
      String(product.category).trim().slice(0, 40),
      price,
      String(product.description || "").trim().slice(0, MAX_DESCRIPTION_CHARS),
      "",
      "",
      "",
      "",
      productFolder.getId(),
      new Date(),
      "",
      publicId
    ]);
    const productRow = sheet.getLastRow();
    sheet.setRowHeight(productRow, 90);
    bumpCatalogVersion_();
    return { ok: true, id: id, publicId: publicId };
  } catch (error) {
    if (productFolder) {
      try { productFolder.setTrashed(true); } catch (cleanupError) { console.error("Could not clean up the failed product upload: " + cleanupError.message); }
    }
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function addProductImage_(productId, imageDataUrl) {
  const image = validateImageData_(imageDataUrl);
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  let file;
  try {
    const sheet = getProductsSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("Primero guarda los datos del producto.");
    const rows = sheet.getRange(2, 1, lastRow - 1, PRODUCT_HEADERS.length).getValues();
    const index = rows.findIndex(function (row) { return String(row[0]) === String(productId); });
    if (index < 0) throw new Error("No se encontró el producto al que pertenece esta imagen.");
    const row = rows[index];
    const images = parseImagesCell_(row[11]);
    if (images.length >= MAX_PRODUCT_IMAGES) throw new Error("Cada producto admite hasta 15 imágenes.");
    const folderId = String(row[9] || "");
    if (!folderId) throw new Error("El producto no tiene una carpeta de imágenes asignada.");
    const folder = DriveApp.getFolderById(folderId);
    const safeName = String(row[1] || "producto").replace(/[\\/:*?"<>|]/g, "-");
    const imageUrl = saveValidatedImage_(image, folder, safeName);
    const match = imageUrl.match(/\/d\/([^/=]+)/);
    if (!match) throw new Error("No se pudo obtener el identificador de la imagen guardada.");
    file = DriveApp.getFileById(match[1]);
    images.push(imageUrl);
    const productRow = index + 2;
    sheet.getRange(productRow, 12).setValue(images.join("|"));
    if (images.length === 1) {
      sheet.getRange(productRow, 7).setFormula("=IMAGE(H" + productRow + ")");
      sheet.getRange(productRow, 8, 1, 2).setValues([[imageUrl, match[1]]]);
    }
    bumpCatalogVersion_();
    return { ok: true, count: images.length, image: imageUrl };
  } catch (error) {
    if (file) try { file.setTrashed(true); } catch (e) {}
    throw error;
  } finally {
    lock.releaseLock();
  }
}

function addProduct_(product) {
  if (!product || !product.imageDataUrl) throw new Error("El producto debe incluir una imagen.");
  const created = createProduct_(product);
  try {
    addProductImage_(created.id, product.imageDataUrl);
    return created;
  } catch (error) {
    deleteProduct_(created.id);
    throw error;
  }
}

function updateProduct_(id, product) {
  if (!product) throw new Error("Faltan los datos del producto.");
  const name = String(product.name || "").trim().slice(0, 80);
  const category = String(product.category || "").trim().slice(0, 40);
  const description = String(product.description || "").trim().slice(0, MAX_DESCRIPTION_CHARS);
  const price = Number(product.price);
  if (!name || !category) throw new Error("El nombre y la categoría son obligatorios.");
  if (!Number.isFinite(price) || price < 0) throw new Error("El precio debe ser un número válido mayor o igual a cero.");

  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = getProductsSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("El producto no existe.");
    const rows = sheet.getRange(2, 1, lastRow - 1, PRODUCT_HEADERS.length).getValues();
    const index = rows.findIndex(function (row) { return String(row[0]) === String(id); });
    if (index < 0) throw new Error("El producto no existe.");
    const row = rows[index];
    const productRow = index + 2;
    sheet.getRange(productRow, 2, 1, 4).setValues([[name, category, price, description]]);
    sheet.getRange(productRow, 6).setValue("");
    if (row[9]) {
      try {
        const publicId = String(row[12] || "");
        DriveApp.getFolderById(String(row[9])).setName(name + " - " + publicId);
      } catch (error) {
        console.error("Could not rename the product folder: " + error.message);
      }
    }
    bumpCatalogVersion_();
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function deleteProductImage_(productId, imageUrl) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = getProductsSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("El producto no existe.");
    const rows = sheet.getRange(2, 1, lastRow - 1, PRODUCT_HEADERS.length).getValues();
    const index = rows.findIndex(function (row) { return String(row[0]) === String(productId); });
    if (index < 0) throw new Error("El producto no existe.");
    const row = rows[index];
    const images = parseImagesCell_(row[11]);
    const target = String(imageUrl || "");
    const remaining = images.filter(function (url) { return url !== target; });
    if (remaining.length === images.length) throw new Error("La imagen no pertenece a este producto.");
    deleteImage_(target);
    const productRow = index + 2;
    sheet.getRange(productRow, 12).setValue(remaining.join("|"));
    if (remaining.length) {
      sheet.getRange(productRow, 8, 1, 2).setValues([[remaining[0], getImageFileId_(remaining[0])]]);
      sheet.getRange(productRow, 7).setFormula("=IMAGE(H" + productRow + ")");
    } else {
      sheet.getRange(productRow, 7).clearContent();
      sheet.getRange(productRow, 8, 1, 2).clearContent();
    }
    bumpCatalogVersion_();
    return { ok: true, count: remaining.length };
  } finally {
    lock.releaseLock();
  }
}

function getImageFileId_(url) {
  const match = String(url || "").match(/\/d\/([^\/=]+)/);
  return match ? match[1] : "";
}

function nextPublicId_() {
  const properties = PropertiesService.getScriptProperties();
  let current = Number(properties.getProperty("NEXT_PUBLIC_ID") || 0);
  const sheet = getProductsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    const ids = sheet.getRange(2, 13, lastRow - 1, 1).getValues();
    const maxExistingId = ids.reduce(function (max, row) {
      const match = String(row[0] || "").match(/^p(\d+)$/);
      return match ? Math.max(max, Number(match[1])) : max;
    }, 0);
    current = Math.max(current, maxExistingId);
  }
  const next = current + 1;
  properties.setProperty("NEXT_PUBLIC_ID", String(next));
  return "p" + next;
}

function deleteProduct_(id) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const normalizedId = String(id || "");
    const sheet = getProductsSheet_();
    const lastRow = sheet.getLastRow();
    if (lastRow < 2) throw new Error("El producto no existe.");
    const rows = sheet.getRange(2, 1, lastRow - 1, PRODUCT_HEADERS.length).getValues();
    const index = rows.findIndex(function (row) { return String(row[0]) === normalizedId; });
    if (index < 0) throw new Error("El producto ya no está en el catálogo.");
    const row = rows[index];
    if (row[9]) {
      try {
        DriveApp.getFolderById(String(row[9])).setTrashed(true);
      } catch (error) {
        console.error("Could not move product image folder to trash: " + error.message);
        deleteProductImages_(row);
      }
    } else {
      deleteProductImages_(row);
    }
    sheet.deleteRow(index + 2);
    bumpCatalogVersion_();
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function deleteProductImages_(row) {
  const images = parseImagesCell_(row[11]);
  if (!images.length) {
    deleteImage_(row[7]);
    return;
  }
  images.forEach(function (image) { deleteImage_(image); });
}

function normalizePaymentMethods_(value) {
  let items = [];
  if (Array.isArray(value)) items = value;
  else if (typeof value === "string") items = value.split(/\||\n|,/);
  else items = [];
  const seen = {};
  const result = [];
  items.forEach(function (item) {
    const name = String(item || "").trim().slice(0, 40);
    const key = name.toLowerCase();
    if (!name || seen[key]) return;
    seen[key] = true;
    result.push(name);
  });
  return result.slice(0, 12);
}

function getPublicSettings_() {
  const properties = PropertiesService.getScriptProperties();
  let paymentMethods = [];
  try {
    paymentMethods = normalizePaymentMethods_(JSON.parse(properties.getProperty("PAYMENT_METHODS") || "[]"));
  } catch (error) {
    paymentMethods = normalizePaymentMethods_(properties.getProperty("PAYMENT_METHODS") || "");
  }
  return {
    contactPhone: properties.getProperty("CONTACT_PHONE") || "",
    supportEmail: properties.getProperty("SUPPORT_EMAIL") || "",
    paymentMethods: paymentMethods
  };
}

function saveSettings_(settings) {
  if (!settings) throw new Error("Faltan los datos de contacto.");
  const phone = String(settings.contactPhone || "").replace(/[^\d+]/g, "").slice(0, 20);
  const email = String(settings.supportEmail || "").trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Escribe un correo de soporte válido.");
  const paymentMethods = normalizePaymentMethods_(settings.paymentMethods);
  const properties = PropertiesService.getScriptProperties();
  properties.setProperty("CONTACT_PHONE", phone);
  properties.setProperty("SUPPORT_EMAIL", email || "");
  properties.setProperty("PAYMENT_METHODS", JSON.stringify(paymentMethods));
  bumpCatalogVersion_();
  return { ok: true, settings: getPublicSettings_() };
}

function getProductsSheet_() {
  const properties = PropertiesService.getScriptProperties();
  let spreadsheetId = properties.getProperty("SPREADSHEET_ID");
  let spreadsheet;
  if (spreadsheetId) {
    spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  } else {
    spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
    if (!spreadsheet) throw new Error("No hay una hoja de c?lculo configurada.");
    spreadsheetId = spreadsheet.getId();
    properties.setProperty("SPREADSHEET_ID", spreadsheetId);
  }
  let sheet = spreadsheet.getSheetByName("Productos");
  if (!sheet) sheet = spreadsheet.insertSheet("Productos");
  ensureProductSchema_(sheet);
  return sheet;
}

function ensureProductSchema_(sheet) {
  const legacy = ["id", "name", "category", "price", "description", "tag", "image", "imageFileId", "imageFolderId", "createdAt"];
  const older = ["id", "name", "category", "price", "description", "tag", "image", "imageFileId", "createdAt"];
  const imageHeaders = ["id", "name", "category", "price", "description", "tag", "imagePreview", "imageUrl", "imageFileId", "imageFolderId", "createdAt"];
  const jsonHeaders = ["id", "name", "category", "price", "description", "tag", "imagePreview", "imageUrl", "imageFileId", "imageFolderId", "createdAt", "imagesJson", "publicId"];

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, PRODUCT_HEADERS.length).setValues([PRODUCT_HEADERS]);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, PRODUCT_HEADERS.length).setFontWeight("bold");
    sheet.setColumnWidth(7, 110);
    return;
  }
  let headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String);
  const same = function (a, b) { return a.length === b.length && a.every(function (h, i) { return h === b[i]; }); };

  if (same(headers, older)) {
    sheet.insertColumnBefore(9);
    sheet.getRange(1, 1, 1, legacy.length).setValues([legacy]);
    headers = legacy;
  }
  if (same(headers, legacy)) {
    sheet.insertColumnBefore(7);
    sheet.getRange(1, 1, 1, imageHeaders.length).setValues([imageHeaders]);
    sheet.getRange(1, 1, 1, imageHeaders.length).setFontWeight("bold");
    sheet.setColumnWidth(7, 110);
    const productCount = sheet.getLastRow() - 1;
    if (productCount > 0) {
      const rows = sheet.getRange(2, 7, productCount, 5).getValues();
      const urls = rows.map(function (row) { return [row[2] ? driveImageUrl_(row[2]) : String(row[1] || "")]; });
      sheet.getRange(2, 8, productCount, 1).setValues(urls);
      sheet.getRange(2, 7, productCount, 1).setFormulas(urls.map(function (value, index) { return ["=IMAGE(H" + (index + 2) + ")"]; }));
      sheet.setRowHeights(2, productCount, 90);
    }
    headers = imageHeaders;
  }
  if (same(headers, imageHeaders)) {
    sheet.insertColumnsAfter(imageHeaders.length, 2);
    sheet.getRange(1, 1, 1, jsonHeaders.length).setValues([jsonHeaders]);
    sheet.getRange(1, 1, 1, jsonHeaders.length).setFontWeight("bold");
    const productCount = sheet.getLastRow() - 1;
    if (productCount > 0) {
      const rows = sheet.getRange(2, 1, productCount, imageHeaders.length).getValues();
      const extras = rows.map(function (row, index) {
        const url = row[7] ? (row[8] ? driveImageUrl_(row[8]) : String(row[7])) : "";
        return [url ? JSON.stringify([{ url: url, fileId: String(row[8] || "") }]) : "[]", "p" + (index + 1)];
      });
      sheet.getRange(2, 12, productCount, 2).setValues(extras);
      PropertiesService.getScriptProperties().setProperty("NEXT_PUBLIC_ID", String(productCount));
    } else {
      PropertiesService.getScriptProperties().setProperty("NEXT_PUBLIC_ID", "0");
    }
    headers = jsonHeaders;
  }
  if (same(headers, jsonHeaders)) {
    // Migrate imagesJson -> images pipe-separated
    sheet.getRange(1, 12).setValue("images");
    const productCount = sheet.getLastRow() - 1;
    if (productCount > 0) {
      const values = sheet.getRange(2, 12, productCount, 1).getValues();
      const migrated = values.map(function (row) { return [parseImagesCell_(row[0]).join("|")]; });
      sheet.getRange(2, 12, productCount, 1).setValues(migrated);
    }
    headers = PRODUCT_HEADERS;
  }
  if (!same(headers, PRODUCT_HEADERS)) {
    throw new Error("La pestaña Productos tiene columnas distintas a las esperadas. Revisa sus encabezados antes de continuar.");
  }
  sheet.setColumnWidth(7, 110);
}

function getRootFolder_() {
  const properties = PropertiesService.getScriptProperties();
  const id = properties.getProperty("DRIVE_FOLDER_ID") || DEFAULT_DRIVE_FOLDER_ID;
  try {
    const folder = DriveApp.getFolderById(id);
    properties.setProperty("DRIVE_FOLDER_ID", id);
    return folder;
  } catch (error) {
    throw new Error("No se pudo acceder a la carpeta raíz de Drive configurada: " + error.message);
  }
}

function getChildFolder_(parent, name) {
  const folderName = String(name);
  const folders = parent.getFoldersByName(folderName);
  return folders.hasNext() ? folders.next() : parent.createFolder(folderName);
}

function getProductFolder_(productName, productId) {
  const safeName = String(productName).replace(/[\\/:*?"<>|]/g, "-");
  return getChildFolder_(getRootFolder_(), safeName + " - " + String(productId));
}

function validateImageData_(dataUrl) {
  const raw = String(dataUrl || "");
  const match = /^data:(image\/(?:png|jpe?g|webp|gif));base64,([\s\S]+)$/i.exec(raw);
  if (!match) throw new Error("Formato de imagen no soportado. Usa JPG, PNG, WebP o GIF.");
  const mime = match[1].toLowerCase().replace("image/jpg", "image/jpeg");
  const base64 = match[2].replace(/\s/g, "");
  if (!base64 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) {
    throw new Error("Los datos de la imagen no son válidos.");
  }
  const padding = base64.slice(-2) === "==" ? 2 : (base64.slice(-1) === "=" ? 1 : 0);
  const bytes = Math.floor(base64.length * 3 / 4) - padding;
  if (bytes > MAX_IMAGE_BYTES) throw new Error("La imagen supera el límite de 5 MB.");
  if (!hasImageSignature_(base64, mime)) {
    throw new Error("El contenido del archivo no coincide con su formato de imagen.");
  }
  return { mime: mime, base64: base64, ext: mime === "image/jpeg" ? "jpg" : mime.split("/")[1], bytes: bytes };
}

function hasImageSignature_(base64, mime) {
  if (base64.length < 16) return false;
  let header;
  try { header = Utilities.base64Decode(base64.slice(0, 16)).map(function (value) { return value & 255; }); } catch (error) { return false; }
  if (mime === "image/jpeg") return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  if (mime === "image/png") return header.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10";
  if (mime === "image/gif") {
    const signature = header.slice(0, 6).map(function (value) { return String.fromCharCode(value); }).join("");
    return signature === "GIF87a" || signature === "GIF89a";
  }
  if (mime === "image/webp") {
    const riff = header.slice(0, 4).map(function (value) { return String.fromCharCode(value); }).join("");
    const webp = header.slice(8, 12).map(function (value) { return String.fromCharCode(value); }).join("");
    return riff === "RIFF" && webp === "WEBP";
  }
  return false;
}

function saveValidatedImage_(image, folder, baseName) {
  const name = String(baseName || "imagen") + "_" + Date.now() + "." + image.ext;
  const safeName = name.replace(/[^a-zA-Z0-9_\-.]/g, "_");
  const blob = Utilities.newBlob(Utilities.base64Decode(image.base64), image.mime, safeName);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return "https://lh3.googleusercontent.com/u/0/d/" + file.getId() + "=s1000";
}

function deleteImage_(url) {
  if (!url) return;
  try {
    const match = String(url).match(/\/d\/([^/=]+)/);
    if (match) DriveApp.getFileById(match[1]).setTrashed(true);
  } catch (error) {
    console.error("No se pudo borrar la imagen: " + error.message);
  }
}

function sha256_(value) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
  return bytes.map(function (byte) {
    const unsigned = (byte + 256) % 256;
    return ("0" + unsigned.toString(16)).slice(-2);
  }).join("");
}

function jsonOutput(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

function validJsonpCallback_(value) {
  const callback = String(value || "");
  return /^kamariJsonp_[A-Za-z0-9_]{12,64}$/.test(callback) ? callback : "";
}

function jsonpOutput_(callback, value) {
  return ContentService.createTextOutput(callback + "(" + JSON.stringify(value) + ");").setMimeType(ContentService.MimeType.JAVASCRIPT);
}

function driveImageUrl_(fileId) {
  return "https://lh3.googleusercontent.com/u/0/d/" + encodeURIComponent(String(fileId)) + "=s1000";
}
