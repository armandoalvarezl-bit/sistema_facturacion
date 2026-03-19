var SHEET_NAME = 'Inventario';
var SALES_SHEET_NAME = 'Ventas';
var USERS_SHEET_NAME = 'Usuarios';
var REQUIRED_HEADERS = ['id', 'sku', 'nombre', 'categoria', 'precio', 'stock', 'lote', 'fecha_vencimiento', 'laboratorio', 'codigo_barras', 'descripcion', 'activo'];
var SALES_HEADERS = ['id', 'ticket_numero', 'fecha', 'hora', 'cliente_nombre', 'cliente_documento', 'metodo_pago', 'recibido', 'cambio', 'subtotal', 'impuesto', 'total', 'items_json', 'creado_en'];
var USER_HEADERS = ['Id', 'Nombre', 'Usuario', 'contraseña', 'Estado'];

function doGet(e) {
  var mode = getParam_(e, 'mode', 'full');

  try {
    if (mode === 'ping') {
      return jsonResponse_({
        ok: true,
        mode: 'ping',
        message: 'Apps Script responde',
        timestamp: new Date().toISOString()
      });
    }

    if (mode === 'debug') {
      return jsonResponse_(debugInfo_());
    }

    if (mode === 'sales') {
      var salesSheet = getSalesSheet_();
      var sales = readSalesItems_(salesSheet);
      return jsonResponse_({
        ok: true,
        mode: 'sales',
        updated_at: new Date().toISOString(),
        total: sales.length,
        sales: sales
      });
    }

    var sheet = getInventorySheet_();
    var items = readInventoryItems_(sheet);

    return jsonResponse_({
      ok: true,
      mode: 'full',
      updated_at: new Date().toISOString(),
      total: items.length,
      items: items
    });
  } catch (error) {
    logError_('doGet', error);
    return jsonResponse_({
      ok: false,
      where: 'doGet',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
}

function doPost(e) {
  try {
    var payload = parseRequestBody_(e);
    var action = String(payload.action || 'upsert').trim().toLowerCase();

    if (action === 'debug') {
      return jsonResponse_({
        ok: true,
        mode: 'post-debug',
        received: payload,
        timestamp: new Date().toISOString()
      });
    }

    if (action === 'authenticate_user') {
      var usersSheet = getUsersSheet_();
      var authResult = authenticateUser_(usersSheet, payload);
      return jsonResponse_(authResult);
    }

    if (action === 'decrement_stock') {
      var sheet = getInventorySheet_();
      var salesItems = payload.items;
      if (!Array.isArray(salesItems) || !salesItems.length) {
        throw new Error('No se recibieron items para descontar stock.');
      }

      decrementStock_(sheet, salesItems);
      return jsonResponse_({
        ok: true,
        action: 'decrement_stock',
        updated_at: new Date().toISOString(),
        total: readInventoryItems_(sheet).length,
        items: readInventoryItems_(sheet)
      });
    }

    if (action === 'receive_order') {
      var sheet = getInventorySheet_();
      var receivedItems = payload.items;
      if (!Array.isArray(receivedItems) || !receivedItems.length) {
        throw new Error('No se recibieron items para ingresar al inventario.');
      }

      receiveOrder_(sheet, receivedItems);
      return jsonResponse_({
        ok: true,
        action: 'receive_order',
        updated_at: new Date().toISOString(),
        total: readInventoryItems_(sheet).length,
        items: readInventoryItems_(sheet)
      });
    }

    if (action === 'bulk_upsert') {
      var sheet = getInventorySheet_();
      var importItems = payload.items;
      if (!Array.isArray(importItems) || !importItems.length) {
        throw new Error('No se recibieron items para importar.');
      }

      var summary = bulkUpsertInventoryItems_(sheet, importItems);
      return jsonResponse_({
        ok: true,
        action: 'bulk_upsert',
        updated_at: new Date().toISOString(),
        summary: summary,
        total: readInventoryItems_(sheet).length,
        items: readInventoryItems_(sheet)
      });
    }

    if (action === 'register_sale') {
      var salesSheet = getSalesSheet_();
      var sale = normalizeIncomingSale_(payload.sale || payload);
      if (!Array.isArray(sale.items) || !sale.items.length) {
        throw new Error('La venta debe contener al menos un item.');
      }

      var savedSale = appendSale_(salesSheet, sale);
      var sales = readSalesItems_(salesSheet);
      return jsonResponse_({
        ok: true,
        action: 'register_sale',
        updated_at: new Date().toISOString(),
        sale: savedSale,
        total: sales.length,
        sales: sales
      });
    }

    if (action !== 'upsert') {
      throw new Error('Acción no soportada: ' + action);
    }

    var sheet = getInventorySheet_();
    var product = normalizeIncomingItem_(payload.item || payload);
    if (!product.nombre) throw new Error('El nombre del producto es obligatorio.');
    if (!product.sku) throw new Error('El SKU del producto es obligatorio.');

    var saved = upsertInventoryItem_(sheet, product);
    var items = readInventoryItems_(sheet);

    return jsonResponse_({
      ok: true,
      action: 'upsert',
      updated_at: new Date().toISOString(),
      item: saved,
      total: items.length,
      items: items
    });
  } catch (error) {
    logError_('doPost', error);
    return jsonResponse_({
      ok: false,
      where: 'doPost',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
}

function debugInfo_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = spreadsheet ? spreadsheet.getSheetByName(SHEET_NAME) : null;
  var allSheetNames = spreadsheet ? spreadsheet.getSheets().map(function(item) { return item.getName(); }) : [];
  var headers = [];
  var rowCount = 0;

  if (sheet) {
    rowCount = sheet.getLastRow();
    if (rowCount > 0) {
      headers = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), REQUIRED_HEADERS.length)).getValues()[0];
    }
  }

  return {
    ok: true,
    mode: 'debug',
    timestamp: new Date().toISOString(),
    spreadsheet_name: spreadsheet ? spreadsheet.getName() : null,
    spreadsheet_id: spreadsheet ? spreadsheet.getId() : null,
    target_sheet: SHEET_NAME,
    target_sheet_exists: !!sheet,
    available_sheets: allSheetNames,
    last_row: rowCount,
    last_column: sheet ? sheet.getLastColumn() : 0,
    headers: headers,
    required_headers: REQUIRED_HEADERS
  };
}

function getInventorySheet_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('No se pudo abrir la hoja de cálculo activa.');
  }

  var sheet = spreadsheet.getSheetByName(SHEET_NAME);
  if (!sheet) {
    throw new Error('No existe la hoja "' + SHEET_NAME + '". Hojas disponibles: ' + spreadsheet.getSheets().map(function(item) {
      return item.getName();
    }).join(', '));
  }

  ensureHeaders_(sheet);
  return sheet;
}

function getSalesSheet_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('No se pudo abrir la hoja de cálculo activa.');
  }

  var sheet = spreadsheet.getSheetByName(SALES_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SALES_SHEET_NAME);
  }

  ensureSalesHeaders_(sheet);
  return sheet;
}

function getUsersSheet_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('No se pudo abrir la hoja de cálculo activa.');
  }

  var sheet = spreadsheet.getSheetByName(USERS_SHEET_NAME);
  if (!sheet) {
    throw new Error('No existe la hoja "' + USERS_SHEET_NAME + '".');
  }

  ensureUsersHeaders_(sheet);
  return sheet;
}

function ensureHeaders_(sheet) {
  var lastColumn = Math.max(sheet.getLastColumn(), REQUIRED_HEADERS.length);
  var existingHeaders = lastColumn ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0] : [];
  var isEmptySheet = sheet.getLastRow() === 0;

  if (isEmptySheet) {
    sheet.getRange(1, 1, 1, REQUIRED_HEADERS.length).setValues([REQUIRED_HEADERS]);
    return;
  }

  for (var i = 0; i < REQUIRED_HEADERS.length; i += 1) {
    if (String(existingHeaders[i] || '').trim() !== REQUIRED_HEADERS[i]) {
      throw new Error('La fila de encabezados no coincide con el formato esperado. Debe ser: ' + REQUIRED_HEADERS.join(', '));
    }
  }
}

function ensureSalesHeaders_(sheet) {
  var lastColumn = Math.max(sheet.getLastColumn(), SALES_HEADERS.length);
  var existingHeaders = lastColumn ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0] : [];
  var isEmptySheet = sheet.getLastRow() === 0;

  if (isEmptySheet) {
    sheet.getRange(1, 1, 1, SALES_HEADERS.length).setValues([SALES_HEADERS]);
    return;
  }

  for (var i = 0; i < SALES_HEADERS.length; i += 1) {
    if (String(existingHeaders[i] || '').trim() !== SALES_HEADERS[i]) {
      throw new Error('La fila de encabezados de ventas no coincide con el formato esperado. Debe ser: ' + SALES_HEADERS.join(', '));
    }
  }
}

function ensureUsersHeaders_(sheet) {
  var lastColumn = Math.max(sheet.getLastColumn(), USER_HEADERS.length);
  var existingHeaders = lastColumn ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0] : [];
  var isEmptySheet = sheet.getLastRow() === 0;

  if (isEmptySheet) {
    sheet.getRange(1, 1, 1, USER_HEADERS.length).setValues([USER_HEADERS]);
    return;
  }

  for (var i = 0; i < USER_HEADERS.length; i += 1) {
    if (String(existingHeaders[i] || '').trim() !== USER_HEADERS[i]) {
      throw new Error('La fila de encabezados de usuarios no coincide con el formato esperado. Debe ser: ' + USER_HEADERS.join(', '));
    }
  }
}

function readInventoryItems_(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  var headers = values[0].map(function(header) {
    return String(header).trim();
  });

  return values.slice(1)
    .filter(function(row) {
      return row.some(function(cell) {
        return String(cell).trim() !== '';
      });
    })
    .map(function(row) {
      var item = rowToItem_(headers, row);
      return normalizeStoredItem_(item);
    });
}

function readSalesItems_(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  var headers = values[0].map(function(header) {
    return String(header).trim();
  });

  return values.slice(1)
    .filter(function(row) {
      return row.some(function(cell) {
        return String(cell).trim() !== '';
      });
    })
    .map(function(row) {
      return normalizeStoredSale_(rowToItem_(headers, row));
    });
}

function rowToItem_(headers, row) {
  var item = {};
  headers.forEach(function(header, index) {
    item[header] = row[index];
  });
  return item;
}

function normalizeStoredItem_(item) {
  return {
    id: String(item.id || '').trim(),
    sku: String(item.sku || '').trim(),
    nombre: String(item.nombre || '').trim(),
    categoria: String(item.categoria || '').trim().toLowerCase(),
    precio: Number(item.precio || 0),
    stock: Number(item.stock || 0),
    lote: String(item.lote || '').trim(),
    fecha_vencimiento: normalizeDateValue_(item.fecha_vencimiento),
    laboratorio: String(item.laboratorio || '').trim(),
    codigo_barras: String(item.codigo_barras || '').trim(),
    descripcion: String(item.descripcion || '').trim(),
    activo: String(item.activo || 'SI').trim().toUpperCase()
  };
}

function normalizeIncomingItem_(item) {
  var normalized = {
    id: String(item.id || '').trim(),
    sku: String(item.sku || '').trim(),
    nombre: String(item.nombre || item.name || '').trim(),
    categoria: String(item.categoria || item.category || 'general').trim().toLowerCase(),
    precio: Number(item.precio != null ? item.precio : item.price || 0),
    stock: Number(item.stock != null ? item.stock : 0),
    lote: String(item.lote || item.batch || '').trim(),
    fecha_vencimiento: normalizeDateValue_(item.fecha_vencimiento || item.expiration_date || ''),
    laboratorio: String(item.laboratorio || item.lab || '').trim(),
    codigo_barras: String(item.codigo_barras || item.barcode || '').trim(),
    descripcion: String(item.descripcion || item.description || '').trim(),
    activo: String(item.activo || item.active || 'SI').trim().toUpperCase()
  };

  if (!normalized.id) {
    normalized.id = normalized.nombre || normalized.sku;
  }

  if (!isFinite(normalized.precio)) normalized.precio = 0;
  if (!isFinite(normalized.stock)) normalized.stock = 0;
  if (normalized.activo !== 'NO') normalized.activo = 'SI';

  return normalized;
}

function normalizeStoredSale_(sale) {
  var items = [];
  try {
    items = JSON.parse(String(sale.items_json || '[]'));
  } catch (error) {
    items = [];
  }

  return {
    id: String(sale.id || '').trim(),
    ticketNumber: String(sale.ticket_numero || '').trim(),
    clientName: String(sale.cliente_nombre || 'Cliente general').trim(),
    clientDocument: String(sale.cliente_documento || '').trim(),
    date: String(sale.fecha || '').trim(),
    time: String(sale.hora || '').trim(),
    paymentMethod: String(sale.metodo_pago || 'Efectivo').trim(),
    cashReceived: Number(sale.recibido || 0),
    change: Number(sale.cambio || 0),
    subtotal: Number(sale.subtotal || 0),
    tax: Number(sale.impuesto || 0),
    total: Number(sale.total || 0),
    items: Array.isArray(items) ? items : []
  };
}

function normalizeIncomingSale_(sale) {
  var now = new Date();
  var dateText = normalizeSalesDateValue_(sale.date || '');
  var timeText = String(sale.time || '').trim();

  return {
    id: String(sale.id || Utilities.getUuid()).trim(),
    ticketNumber: String(sale.ticketNumber || '').trim(),
    clientName: String(sale.clientName || 'Cliente general').trim(),
    clientDocument: String(sale.clientDocument || '').trim(),
    date: dateText || Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd'),
    time: timeText || Utilities.formatDate(now, Session.getScriptTimeZone(), 'HH:mm'),
    paymentMethod: String(sale.paymentMethod || 'Efectivo').trim(),
    cashReceived: Number(sale.cashReceived || 0),
    change: Number(sale.change || 0),
    subtotal: Number(sale.subtotal || 0),
    tax: Number(sale.tax || 0),
    total: Number(sale.total || 0),
    items: Array.isArray(sale.items) ? sale.items : []
  };
}

function authenticateUser_(sheet, payload) {
  var username = String(payload.username || payload.usuario || '').trim().toLowerCase();
  var password = String(payload.password || payload.clave || '').trim();

  if (!username) {
    throw new Error('El usuario es obligatorio.');
  }
  if (!password) {
    throw new Error('La clave es obligatoria.');
  }

  var values = sheet.getDataRange().getValues();
  if (values.length < 2) {
    throw new Error('La hoja de usuarios no contiene registros.');
  }

  var headers = values[0].map(function(header) {
    return String(header).trim();
  });

  for (var rowIndex = 1; rowIndex < values.length; rowIndex += 1) {
    var user = rowToItem_(headers, values[rowIndex]);
    var storedUsername = String(user.Usuario || '').trim().toLowerCase();
    var storedPassword = String(user['contraseña'] || '').trim();
    var active = String(user.Estado || 'Activo').trim().toUpperCase();

    if (storedUsername !== username) continue;

    if (active !== 'ACTIVO' && active !== 'SI') {
      throw new Error('El usuario se encuentra inactivo.');
    }

    if (storedPassword !== password) {
      throw new Error('Clave incorrecta.');
    }

    return {
      ok: true,
      action: 'authenticate_user',
      user: {
        id: String(user.Id || '').trim(),
        username: storedUsername,
        name: String(user.Nombre || storedUsername).trim(),
        role: 'user'
      },
      timestamp: new Date().toISOString()
    };
  }

  throw new Error('Usuario no encontrado.');
}

function normalizeSalesDateValue_(value) {
  if (!value) return '';

  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }

  var text = String(value).trim();
  if (!text) return '';

  var isoValue = normalizeDateValue_(text);
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoValue)) {
    return isoValue;
  }

  var latinMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (latinMatch) {
    return latinMatch[3] + '-' + latinMatch[2] + '-' + latinMatch[1];
  }

  return text;
}

function upsertInventoryItem_(sheet, item) {
  var values = sheet.getDataRange().getValues();
  var headers = values.length ? values[0].map(function(header) {
    return String(header).trim();
  }) : REQUIRED_HEADERS.slice();

  var targetRowIndex = -1;
  for (var rowIndex = 1; rowIndex < values.length; rowIndex += 1) {
    var current = normalizeStoredItem_(rowToItem_(headers, values[rowIndex]));
    if ((item.id && current.id === item.id) || (item.sku && current.sku === item.sku)) {
      targetRowIndex = rowIndex + 1;
      break;
    }
  }

  var rowValues = headers.map(function(header) {
    return item[header] != null ? item[header] : '';
  });

  if (targetRowIndex === -1) {
    sheet.appendRow(rowValues);
  } else {
    sheet.getRange(targetRowIndex, 1, 1, rowValues.length).setValues([rowValues]);
  }

  return item;
}

function appendSale_(sheet, sale) {
  var values = sheet.getDataRange().getValues();
  var nextNumber = Math.max(values.length, 1);
  var normalized = normalizeIncomingSale_(sale);
  if (!normalized.ticketNumber) {
    normalized.ticketNumber = 'T-' + ('0000' + nextNumber).slice(-4);
  }

  var createdAt = new Date().toISOString();
  var rowValues = [
    normalized.id,
    normalized.ticketNumber,
    normalized.date,
    normalized.time,
    normalized.clientName,
    normalized.clientDocument,
    normalized.paymentMethod,
    normalized.cashReceived,
    normalized.change,
    normalized.subtotal,
    normalized.tax,
    normalized.total,
    JSON.stringify(normalized.items),
    createdAt
  ];

  sheet.appendRow(rowValues);
  return normalized;
}

function bulkUpsertInventoryItems_(sheet, items) {
  var values = sheet.getDataRange().getValues();
  var headers = values.length ? values[0].map(function(header) {
    return String(header).trim();
  }) : REQUIRED_HEADERS.slice();
  var created = 0;
  var updated = 0;

  items.forEach(function(rawItem, index) {
    var item = normalizeIncomingItem_(rawItem);
    if (!item.nombre) throw new Error('El nombre del producto es obligatorio en la fila ' + (index + 2) + '.');
    if (!item.sku) throw new Error('El SKU del producto es obligatorio en la fila ' + (index + 2) + '.');

    var targetRowIndex = -1;
    for (var rowIndex = 1; rowIndex < values.length; rowIndex += 1) {
      var current = normalizeStoredItem_(rowToItem_(headers, values[rowIndex]));
      if ((item.id && current.id === item.id) || (item.sku && current.sku === item.sku)) {
        targetRowIndex = rowIndex;
        break;
      }
    }

    var rowValues = headers.map(function(header) {
      return item[header] != null ? item[header] : '';
    });

    if (targetRowIndex === -1) {
      values.push(rowValues);
      created += 1;
    } else {
      values[targetRowIndex] = rowValues;
      updated += 1;
    }
  });

  if (values.length === 1) {
    sheet.getRange(1, 1, 1, headers.length).setValues(values);
  } else {
    sheet.getRange(1, 1, values.length, headers.length).setValues(values);
  }

  return {
    created: created,
    updated: updated,
    processed: items.length
  };
}

function decrementStock_(sheet, items) {
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) {
    throw new Error('La hoja no contiene productos para descontar.');
  }

  var headers = values[0].map(function(header) {
    return String(header).trim();
  });
  var stockIndex = headers.indexOf('stock');
  if (stockIndex === -1) {
    throw new Error('No existe la columna "stock" en la hoja.');
  }

  var updates = items.map(function(item) {
    return {
      id: String(item.id || '').trim(),
      sku: String(item.sku || '').trim(),
      quantity: Number(item.quantity || 0)
    };
  });

  updates.forEach(function(update) {
    if (!update.id && !update.sku) {
      throw new Error('Cada item debe incluir id o sku para descontar stock.');
    }
    if (!isFinite(update.quantity) || update.quantity <= 0) {
      throw new Error('La cantidad a descontar debe ser mayor que cero.');
    }
  });

  for (var rowIndex = 1; rowIndex < values.length; rowIndex += 1) {
    var current = normalizeStoredItem_(rowToItem_(headers, values[rowIndex]));
    var matchedUpdate = null;

    for (var updateIndex = 0; updateIndex < updates.length; updateIndex += 1) {
      var update = updates[updateIndex];
      if ((update.id && current.id === update.id) || (update.sku && current.sku === update.sku)) {
        matchedUpdate = update;
        break;
      }
    }

    if (!matchedUpdate) continue;

    if (current.stock < matchedUpdate.quantity) {
      throw new Error('Stock insuficiente para "' + current.nombre + '". Disponible: ' + current.stock + ', solicitado: ' + matchedUpdate.quantity);
    }

    values[rowIndex][stockIndex] = current.stock - matchedUpdate.quantity;
    matchedUpdate.applied = true;
  }

  updates.forEach(function(update) {
    if (!update.applied) {
      throw new Error('No se encontró el producto para descontar stock: ' + (update.sku || update.id));
    }
  });

  sheet.getRange(2, 1, values.length - 1, headers.length).setValues(values.slice(1));
}

function receiveOrder_(sheet, items) {
  var values = sheet.getDataRange().getValues();
  var headers = values.length ? values[0].map(function(header) {
    return String(header).trim();
  }) : REQUIRED_HEADERS.slice();

  var normalizedItems = items.map(function(item) {
    var normalized = normalizeIncomingItem_(item);
    normalized.quantity = Number(item.quantity != null ? item.quantity : item.cantidad != null ? item.cantidad : item.stock != null ? item.stock : 0);
    if (!isFinite(normalized.quantity) || normalized.quantity <= 0) {
      throw new Error('Cada item del pedido debe traer una cantidad válida mayor que cero.');
    }
    if (!normalized.sku) {
      throw new Error('Cada item del pedido debe traer SKU.');
    }
    return normalized;
  });

  normalizedItems.forEach(function(incoming) {
    var targetRowIndex = -1;

    for (var rowIndex = 1; rowIndex < values.length; rowIndex += 1) {
      var current = normalizeStoredItem_(rowToItem_(headers, values[rowIndex]));
      if ((incoming.id && current.id === incoming.id) || (incoming.sku && current.sku === incoming.sku)) {
        targetRowIndex = rowIndex;
        break;
      }
    }

    if (targetRowIndex === -1) {
      var newItem = {
        id: incoming.id || incoming.nombre || incoming.sku,
        sku: incoming.sku,
        nombre: incoming.nombre || incoming.sku,
        categoria: incoming.categoria || 'general',
        precio: incoming.precio || 0,
        stock: incoming.quantity,
        lote: incoming.lote || '',
        fecha_vencimiento: incoming.fecha_vencimiento || '',
        laboratorio: incoming.laboratorio || '',
        codigo_barras: incoming.codigo_barras || '',
        descripcion: incoming.descripcion || '',
        activo: incoming.activo || 'SI'
      };

      values.push(headers.map(function(header) {
        return newItem[header] != null ? newItem[header] : '';
      }));
      return;
    }

    var currentItem = normalizeStoredItem_(rowToItem_(headers, values[targetRowIndex]));
    var updatedItem = {
      id: incoming.id || currentItem.id,
      sku: incoming.sku || currentItem.sku,
      nombre: incoming.nombre || currentItem.nombre,
      categoria: incoming.categoria || currentItem.categoria,
      precio: incoming.precio || currentItem.precio,
      stock: Number(currentItem.stock || 0) + incoming.quantity,
      lote: incoming.lote || currentItem.lote,
      fecha_vencimiento: incoming.fecha_vencimiento || currentItem.fecha_vencimiento,
      laboratorio: incoming.laboratorio || currentItem.laboratorio,
      codigo_barras: incoming.codigo_barras || currentItem.codigo_barras,
      descripcion: incoming.descripcion || currentItem.descripcion,
      activo: incoming.activo || currentItem.activo || 'SI'
    };

    values[targetRowIndex] = headers.map(function(header) {
      return updatedItem[header] != null ? updatedItem[header] : '';
    });
  });

  if (values.length === 1) {
    sheet.getRange(1, 1, 1, headers.length).setValues(values);
  } else {
    sheet.getRange(1, 1, values.length, headers.length).setValues(values);
  }
}

function parseRequestBody_(e) {
  if (!e || !e.postData || !e.postData.contents) {
    return {};
  }

  var raw = String(e.postData.contents || '').trim();
  if (!raw) return {};

  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error('No se pudo leer el cuerpo JSON de la solicitud.');
  }
}

function getParam_(e, key, fallback) {
  if (!e || !e.parameter) return fallback;
  var value = e.parameter[key];
  return value == null || value === '' ? fallback : String(value);
}

function normalizeDateValue_(value) {
  if (!value) return '';

  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }

  var text = String(value).trim();
  if (!text) return '';

  var isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return isoMatch[0];

  var parsed = new Date(text);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }

  return text;
}

function logError_(where, error) {
  console.error(where + ': ' + (error && error.stack ? error.stack : error));
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
