CREATE DATABASE IF NOT EXISTS db_posfarma
CHARACTER SET utf8mb4
COLLATE utf8mb4_unicode_ci;

USE db_posfarma;

CREATE TABLE IF NOT EXISTS usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  username VARCHAR(60) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  rol ENUM('admin', 'supervisor', 'cajero') NOT NULL DEFAULT 'cajero',
  activo ENUM('SI', 'NO') NOT NULL DEFAULT 'SI',
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS clientes (
  id VARCHAR(80) PRIMARY KEY,
  nombre VARCHAR(120) NOT NULL,
  documento VARCHAR(40) NOT NULL UNIQUE,
  telefono VARCHAR(30) NULL,
  compras INT NOT NULL DEFAULT 0,
  puntos INT NOT NULL DEFAULT 0,
  total_gastado DECIMAL(14,2) NOT NULL DEFAULT 0,
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inventario (
  id VARCHAR(80) PRIMARY KEY,
  sku VARCHAR(50) NOT NULL UNIQUE,
  nombre VARCHAR(160) NOT NULL,
  categoria VARCHAR(60) NOT NULL,
  precio DECIMAL(14,2) NOT NULL DEFAULT 0,
  stock INT NOT NULL DEFAULT 0,
  lote VARCHAR(80) NULL,
  fecha_vencimiento DATE NULL,
  laboratorio VARCHAR(120) NULL,
  codigo_barras VARCHAR(80) NULL,
  descripcion TEXT NULL,
  activo ENUM('SI', 'NO') NOT NULL DEFAULT 'SI',
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_inventario_categoria (categoria),
  KEY idx_inventario_nombre (nombre)
);

CREATE TABLE IF NOT EXISTS ventas (
  id VARCHAR(80) PRIMARY KEY,
  ticket_numero VARCHAR(40) NOT NULL UNIQUE,
  cliente_id VARCHAR(80) NULL,
  cliente_nombre VARCHAR(120) NOT NULL,
  cliente_documento VARCHAR(40) NULL,
  fecha DATE NOT NULL,
  hora TIME NULL,
  metodo_pago VARCHAR(30) NOT NULL,
  efectivo_recibido DECIMAL(14,2) NOT NULL DEFAULT 0,
  cambio DECIMAL(14,2) NOT NULL DEFAULT 0,
  subtotal DECIMAL(14,2) NOT NULL DEFAULT 0,
  iva DECIMAL(14,2) NOT NULL DEFAULT 0,
  puntos_redimidos INT NOT NULL DEFAULT 0,
  descuento_fidelidad DECIMAL(14,2) NOT NULL DEFAULT 0,
  puntos_ganados INT NOT NULL DEFAULT 0,
  total DECIMAL(14,2) NOT NULL DEFAULT 0,
  estado ENUM('ACTIVA', 'ANULADA') NOT NULL DEFAULT 'ACTIVA',
  anulada_en DATETIME NULL,
  anulada_por VARCHAR(120) NULL,
  motivo_anulacion VARCHAR(255) NULL,
  creado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_ventas_fecha (fecha),
  KEY idx_ventas_estado (estado),
  CONSTRAINT fk_ventas_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id)
);

CREATE TABLE IF NOT EXISTS detalle_venta (
  id INT AUTO_INCREMENT PRIMARY KEY,
  venta_id VARCHAR(80) NOT NULL,
  inventario_id VARCHAR(80) NOT NULL,
  nombre_producto VARCHAR(160) NOT NULL,
  precio_unitario DECIMAL(14,2) NOT NULL DEFAULT 0,
  cantidad INT NOT NULL DEFAULT 1,
  subtotal_linea DECIMAL(14,2) NOT NULL DEFAULT 0,
  KEY idx_detalle_venta_venta_id (venta_id),
  CONSTRAINT fk_detalle_venta FOREIGN KEY (venta_id) REFERENCES ventas(id) ON DELETE CASCADE,
  CONSTRAINT fk_detalle_inventario FOREIGN KEY (inventario_id) REFERENCES inventario(id)
);

CREATE TABLE IF NOT EXISTS cierres_caja (
  id VARCHAR(80) PRIMARY KEY,
  numero_cierre VARCHAR(40) NOT NULL UNIQUE,
  fecha DATE NOT NULL,
  creado_en DATETIME NOT NULL,
  usuario VARCHAR(120) NOT NULL,
  monto_apertura DECIMAL(14,2) NOT NULL DEFAULT 0,
  ventas_efectivo DECIMAL(14,2) NOT NULL DEFAULT 0,
  ventas_tarjeta DECIMAL(14,2) NOT NULL DEFAULT 0,
  ventas_transferencia DECIMAL(14,2) NOT NULL DEFAULT 0,
  retiros_total DECIMAL(14,2) NOT NULL DEFAULT 0,
  gastos DECIMAL(14,2) NOT NULL DEFAULT 0,
  efectivo_contado DECIMAL(14,2) NOT NULL DEFAULT 0,
  efectivo_esperado DECIMAL(14,2) NOT NULL DEFAULT 0,
  diferencia DECIMAL(14,2) NOT NULL DEFAULT 0,
  transacciones INT NOT NULL DEFAULT 0,
  total_ventas DECIMAL(14,2) NOT NULL DEFAULT 0,
  unidades INT NOT NULL DEFAULT 0,
  observaciones TEXT NULL,
  KEY idx_cierres_caja_fecha (fecha)
);

CREATE TABLE IF NOT EXISTS cierres_caja_ventas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  cierre_id VARCHAR(80) NOT NULL,
  venta_id VARCHAR(80) NULL,
  ticket_numero VARCHAR(40) NOT NULL,
  total DECIMAL(14,2) NOT NULL DEFAULT 0,
  hora TIME NULL,
  cliente_nombre VARCHAR(120) NOT NULL,
  metodo_pago VARCHAR(30) NOT NULL,
  CONSTRAINT fk_cierre_ventas_cierre FOREIGN KEY (cierre_id) REFERENCES cierres_caja(id) ON DELETE CASCADE,
  CONSTRAINT fk_cierre_ventas_venta FOREIGN KEY (venta_id) REFERENCES ventas(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS retiros_caja (
  id VARCHAR(80) PRIMARY KEY,
  retiro_numero VARCHAR(40) NOT NULL UNIQUE,
  fecha DATE NOT NULL,
  hora TIME NULL,
  monto DECIMAL(14,2) NOT NULL,
  motivo VARCHAR(255) NULL,
  cajero_usuario VARCHAR(60) NULL,
  cajero_nombre VARCHAR(120) NOT NULL,
  supervisor_usuario VARCHAR(60) NULL,
  supervisor_nombre VARCHAR(120) NULL,
  creado_en DATETIME NULL,
  KEY idx_retiros_caja_fecha (fecha)
);

CREATE TABLE IF NOT EXISTS perfil_farmacia (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(160) NOT NULL,
  nit VARCHAR(40) NULL,
  telefono VARCHAR(30) NULL,
  email VARCHAR(120) NULL,
  direccion VARCHAR(180) NULL,
  ciudad VARCHAR(120) NULL,
  encargado VARCHAR(120) NULL,
  logo_url TEXT NULL,
  actualizado_en TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

INSERT INTO clientes (id, nombre, documento, telefono, compras, puntos, total_gastado)
VALUES
('cliente-general', 'Cliente general', '222222222', '', 0, 0, 0),
('cliente-maria-gomez', 'Maria Gomez', '10203040', '3001234567', 2, 0, 0)
ON DUPLICATE KEY UPDATE
nombre = VALUES(nombre),
telefono = VALUES(telefono),
compras = VALUES(compras);

INSERT INTO usuarios (nombre, username, password_hash, rol, activo)
VALUES
('Administrador', 'admin', 'cambia_esta_clave', 'admin', 'SI'),
('Supervisor', 'supervisor', 'cambia_esta_clave', 'supervisor', 'SI'),
('Cajero', 'cajero', 'cambia_esta_clave', 'cajero', 'SI')
ON DUPLICATE KEY UPDATE
nombre = VALUES(nombre),
rol = VALUES(rol),
activo = VALUES(activo);

INSERT INTO inventario (
  id, sku, nombre, categoria, precio, stock, lote, fecha_vencimiento,
  laboratorio, codigo_barras, descripcion, activo
)
VALUES
('inv-acetaminofen-500', 'FP-001', 'Acetaminofen 500 mg', 'analgesico', 8500, 120, 'LT-001', '2027-12-31', 'Genfar', '770100100001', 'Tabletas x 100 unidades', 'SI'),
('inv-ibuprofeno-400', 'FP-002', 'Ibuprofeno 400 mg', 'analgesico', 12500, 80, 'LT-002', '2027-10-15', 'MK', '770100100002', 'Capsulas blandas x 50', 'SI'),
('inv-vitamina-c-1g', 'FP-003', 'Vitamina C 1 g', 'vitamina', 18900, 65, 'LT-003', '2028-01-20', 'Natural Freshly', '770100100003', 'Tabletas efervescentes', 'SI'),
('inv-protector-solar-50', 'FP-004', 'Protector solar FPS 50', 'cuidado', 42000, 25, 'LT-004', '2028-06-30', 'La Roche Posay', '770100100004', 'Presentacion 120 ml', 'SI'),
('inv-alcohol-antiseptico', 'FP-005', 'Alcohol antiseptico', 'cuidado', 9800, 140, 'LT-005', '2029-03-31', 'JGB', '770100100005', 'Frasco 350 ml', 'SI'),
('inv-multivitaminico-adulto', 'FP-006', 'Multivitaminico adulto', 'vitamina', 26500, 45, 'LT-006', '2028-09-18', 'Centrum', '770100100006', 'Frasco x 60 capsulas', 'SI')
ON DUPLICATE KEY UPDATE
sku = VALUES(sku),
nombre = VALUES(nombre),
categoria = VALUES(categoria),
precio = VALUES(precio),
stock = VALUES(stock),
lote = VALUES(lote),
fecha_vencimiento = VALUES(fecha_vencimiento),
laboratorio = VALUES(laboratorio),
codigo_barras = VALUES(codigo_barras),
descripcion = VALUES(descripcion),
activo = VALUES(activo);

INSERT INTO perfil_farmacia (nombre, nit, telefono, email, direccion, ciudad, encargado, logo_url)
SELECT 'Farma POS', '', '', '', '', '', '', ''
WHERE NOT EXISTS (
  SELECT 1 FROM perfil_farmacia
);

SELECT 'BASE CREADA OK' AS mensaje;
SHOW TABLES;
SELECT COUNT(*) AS total_usuarios FROM usuarios;
SELECT COUNT(*) AS total_clientes FROM clientes;
SELECT COUNT(*) AS total_inventario FROM inventario;
