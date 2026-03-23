var SHEET_NAME = 'Inventario';
var SALES_SHEET_NAME = 'Ventas';
var USERS_SHEET_NAME = 'Usuarios';
var WITHDRAWALS_SHEET_NAME = 'Retiros';
var SETTINGS_SHEET_NAME = 'Info';
var REQUIRED_HEADERS = ['id', 'sku', 'nombre', 'categoria', 'precio', 'stock', 'lote', 'fecha_vencimiento', 'laboratorio', 'codigo_barras', 'descripcion', 'activo'];
var SALES_HEADERS = ['id', 'ticket_numero', 'fecha', 'hora', 'cliente_nombre', 'cliente_documento', 'metodo_pago', 'recibido', 'cambio', 'subtotal', 'impuesto', 'total', 'items_json', 'creado_en'];
var USER_HEADERS = ['Id', 'Nombre', 'Usuario', 'contraseña', 'Estado'];
var WITHDRAWALS_HEADERS = ['id', 'retiro_numero', 'fecha', 'hora', 'monto', 'motivo', 'cajero_usuario', 'cajero_nombre', 'supervisor_usuario', 'supervisor_nombre', 'creado_en'];
var SETTINGS_HEADERS = ['clave', 'valor'];
var COMPANY_PROFILE_KEYS = ['name', 'nit', 'phone', 'email', 'address', 'city', 'manager', 'logo_url'];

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

    if (mode === 'withdrawals') {
      var withdrawalsSheet = getWithdrawalsSheet_();
      var withdrawals = readWithdrawalItems_(withdrawalsSheet);
      return jsonResponse_({
        ok: true,
        mode: 'withdrawals',
        updated_at: new Date().toISOString(),
        total: withdrawals.length,
        withdrawals: withdrawals
      });
    }

    if (mode === 'company') {
      var settingsSheet = getSettingsSheet_();
      return jsonResponse_({
        ok: true,
        mode: 'company',
        updated_at: new Date().toISOString(),
        profile: readCompanyProfile_(settingsSheet)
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

    if (action === 'save_company_profile') {
      var settingsSheet = getSettingsSheet_();
      var profile = normalizeCompanyProfile_(payload.profile || payload);
      var savedProfile = saveCompanyProfile_(settingsSheet, profile);
      return jsonResponse_({
        ok: true,
        action: 'save_company_profile',
        updated_at: new Date().toISOString(),
        profile: savedProfile
      });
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

    if (action === 'register_withdrawal') {
      var withdrawalsSheet = getWithdrawalsSheet_();
      var usersSheet = getUsersSheet_();
      var withdrawal = normalizeIncomingWithdrawal_(payload.withdrawal || payload);
      var supervisorAuth = authenticateUser_(usersSheet, {
        username: payload.supervisor_username || payload.supervisorUsername || '',
        password: payload.supervisor_password || payload.supervisorPassword || ''
      });

      if (!supervisorAuth.ok || !supervisorAuth.user) {
        throw new Error('No fue posible validar al supervisor.');
      }

      if (supervisorAuth.user.role !== 'admin' && supervisorAuth.user.role !== 'supervisor') {
        throw new Error('Solo un administrador o supervisor puede autorizar retiros.');
      }

      withdrawal.supervisorUsername = supervisorAuth.user.username;
      withdrawal.supervisorName = supervisorAuth.user.name;

      var savedWithdrawal = appendWithdrawal_(withdrawalsSheet, withdrawal);
      var withdrawals = readWithdrawalItems_(withdrawalsSheet);
      return jsonResponse_({
        ok: true,
        action: 'register_withdrawal',
        updated_at: new Date().toISOString(),
        withdrawal: savedWithdrawal,
        total: withdrawals.length,
        withdrawals: withdrawals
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

function getWithdrawalsSheet_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('No se pudo abrir la hoja de cálculo activa.');
  }

  var sheet = spreadsheet.getSheetByName(WITHDRAWALS_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(WITHDRAWALS_SHEET_NAME);
  }

  ensureWithdrawalsHeaders_(sheet);
  return sheet;
}

function getSettingsSheet_() {
  var spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  if (!spreadsheet) {
    throw new Error('No se pudo abrir la hoja de cálculo activa.');
  }

  var sheet = spreadsheet.getSheetByName(SETTINGS_SHEET_NAME);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SETTINGS_SHEET_NAME);
  }

  ensureSettingsHeaders_(sheet);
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

function ensureWithdrawalsHeaders_(sheet) {
  var lastColumn = Math.max(sheet.getLastColumn(), WITHDRAWALS_HEADERS.length);
  var existingHeaders = lastColumn ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0] : [];
  var isEmptySheet = sheet.getLastRow() === 0;

  if (isEmptySheet) {
    sheet.getRange(1, 1, 1, WITHDRAWALS_HEADERS.length).setValues([WITHDRAWALS_HEADERS]);
    return;
  }

  for (var i = 0; i < WITHDRAWALS_HEADERS.length; i += 1) {
    if (String(existingHeaders[i] || '').trim() !== WITHDRAWALS_HEADERS[i]) {
      throw new Error('La fila de encabezados de retiros no coincide con el formato esperado. Debe ser: ' + WITHDRAWALS_HEADERS.join(', '));
    }
  }
}

function ensureSettingsHeaders_(sheet) {
  var lastColumn = Math.max(sheet.getLastColumn(), SETTINGS_HEADERS.length);
  var existingHeaders = lastColumn ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0] : [];
  var isEmptySheet = sheet.getLastRow() === 0;

  if (isEmptySheet) {
    sheet.getRange(1, 1, 1, SETTINGS_HEADERS.length).setValues([SETTINGS_HEADERS]);
    return;
  }

  for (var i = 0; i < SETTINGS_HEADERS.length; i += 1) {
    if (String(existingHeaders[i] || '').trim() !== SETTINGS_HEADERS[i]) {
      throw new Error('La fila de encabezados de configuración no coincide con el formato esperado. Debe ser: ' + SETTINGS_HEADERS.join(', '));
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

function readWithdrawalItems_(sheet) {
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
      return normalizeStoredWithdrawal_(rowToItem_(headers, row));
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

function normalizeStoredWithdrawal_(withdrawal) {
  return {
    id: String(withdrawal.id || '').trim(),
    withdrawalNumber: String(withdrawal.retiro_numero || '').trim(),
    date: normalizeSalesDateValue_(withdrawal.fecha || ''),
    time: String(withdrawal.hora || '').trim(),
    amount: Number(withdrawal.monto || 0),
    reason: String(withdrawal.motivo || '').trim(),
    cashierUsername: String(withdrawal.cajero_usuario || '').trim(),
    cashierName: String(withdrawal.cajero_nombre || '').trim(),
    supervisorUsername: String(withdrawal.supervisor_usuario || '').trim(),
    supervisorName: String(withdrawal.supervisor_nombre || '').trim(),
    createdAt: String(withdrawal.creado_en || '').trim()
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

function normalizeIncomingWithdrawal_(withdrawal) {
  var now = new Date();
  var dateText = normalizeSalesDateValue_(withdrawal.date || '');
  var timeText = String(withdrawal.time || '').trim();

  return {
    id: String(withdrawal.id || Utilities.getUuid()).trim(),
    withdrawalNumber: String(withdrawal.withdrawalNumber || '').trim(),
    date: dateText || Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyy-MM-dd'),
    time: timeText || Utilities.formatDate(now, Session.getScriptTimeZone(), 'HH:mm'),
    amount: Number(withdrawal.amount || 0),
    reason: String(withdrawal.reason || '').trim(),
    cashierUsername: String(withdrawal.cashierUsername || '').trim(),
    cashierName: String(withdrawal.cashierName || '').trim(),
    supervisorUsername: String(withdrawal.supervisorUsername || '').trim(),
    supervisorName: String(withdrawal.supervisorName || '').trim(),
    createdAt: String(withdrawal.createdAt || now.toISOString()).trim()
  };
}

function normalizeCompanyProfile_(profile) {
  return {
    name: String(profile.name || '').trim(),
    nit: String(profile.nit || '').trim(),
    phone: String(profile.phone || '').trim(),
    email: String(profile.email || '').trim(),
    address: String(profile.address || '').trim(),
    city: String(profile.city || '').trim(),
    manager: String(profile.manager || '').trim(),
    logo_url: String(profile.logo_url || profile.logoUrl || '').trim()
  };
}

function readCompanyProfile_(sheet) {
  var values = sheet.getDataRange().getValues();
  var profile = normalizeCompanyProfile_({});

  if (values.length < 2) {
    return profile;
  }

  for (var rowIndex = 1; rowIndex < values.length; rowIndex += 1) {
    var key = String(values[rowIndex][0] || '').trim();
    if (!key || COMPANY_PROFILE_KEYS.indexOf(key) === -1) continue;
    profile[key] = String(values[rowIndex][1] || '').trim();
  }

  return profile;
}

function saveCompanyProfile_(sheet, profile) {
  var normalized = normalizeCompanyProfile_(profile);
  var rows = [SETTINGS_HEADERS];

  COMPANY_PROFILE_KEYS.forEach(function(key) {
    rows.push([key, normalized[key] || '']);
  });

  sheet.clearContents();
  sheet.getRange(1, 1, rows.length, SETTINGS_HEADERS.length).setValues(rows);
  return normalized;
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
    var storedUsername = String(getUserField_(user, ['Usuario', 'usuario', 'USUARIO', 'User', 'user', 'Login', 'login', 'Correo', 'correo', 'Email', 'email']) || '').trim().toLowerCase();
    var storedPassword = String(getUserField_(user, ['contraseña', 'Contraseña', 'Password', 'password', 'Clave', 'clave']) || '').trim();
    var active = String(getUserField_(user, ['Estado', 'estado', 'STATUS', 'Status', 'Activo', 'activo']) || 'Activo').trim().toUpperCase();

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
        role: normalizeUserRole_(getUserRole_(user, storedUsername))
      },
      timestamp: new Date().toISOString()
    };
  }

  throw new Error('Usuario no encontrado.');
}

function getUserField_(user, possibleKeys) {
  for (var index = 0; index < possibleKeys.length; index += 1) {
    var key = possibleKeys[index];
    if (!Object.prototype.hasOwnProperty.call(user, key)) continue;
    var value = user[key];
    if (String(value || '').trim()) return value;
  }
  return '';
}

function getUserRole_(user, username) {
  var value = String(getUserField_(user, ['Rol', 'rol', 'ROLE', 'Perfil', 'perfil', 'Cargo', 'cargo', 'Tipo', 'tipo', 'Tipo usuario', 'tipo usuario', 'TipoUsuario', 'tipo_usuario', 'Permiso', 'permiso', 'Permisos', 'permisos', 'Nivel', 'nivel', 'Administrador', 'administrador', 'Admin', 'admin', 'Acceso', 'acceso']) || '').trim();
  if (value) return value;

  if (username === 'admin' || username === 'administrador') return 'admin';
  if (username === 'supervisor') return 'supervisor';
  return 'cajero';
}

function normalizeUserRole_(role) {
  var value = String(role || '').trim().toLowerCase();

  if (!value) return 'cajero';
  if (value.indexOf('admin') !== -1) return 'admin';
  if (value.indexOf('super') !== -1) return 'supervisor';
  if (value.indexOf('caj') !== -1 || value.indexOf('cash') !== -1 || value.indexOf('user') !== -1 || value.indexOf('usuario') !== -1 || value.indexOf('caja') !== -1) return 'cajero';
  return 'cajero';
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

function appendWithdrawal_(sheet, withdrawal) {
  var values = sheet.getDataRange().getValues();
  var nextNumber = Math.max(values.length, 1);
  var normalized = normalizeIncomingWithdrawal_(withdrawal);
  if (!normalized.withdrawalNumber) {
    normalized.withdrawalNumber = 'R-' + ('0000' + nextNumber).slice(-4);
  }

  var rowValues = [
    normalized.id,
    normalized.withdrawalNumber,
    normalized.date,
    normalized.time,
    normalized.amount,
    normalized.reason,
    normalized.cashierUsername,
    normalized.cashierName,
    normalized.supervisorUsername,
    normalized.supervisorName,
    normalized.createdAt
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

