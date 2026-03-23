# Plantilla para volver a montar el sistema online

Este sistema toma datos remotos desde 3 hojas con estos nombres exactos:

- `Inventario`
- `Ventas`
- `Usuarios`

Archivos incluidos en esta carpeta:

- `farmapos-online.xml`: archivo de Excel con las 3 hojas en un solo archivo.
- `Inventario.csv`: plantilla individual del inventario.
- `Ventas.csv`: plantilla individual de ventas.
- `Usuarios.csv`: plantilla individual de usuarios.

Pasos recomendados en Google Sheets:

1. Crea una hoja de calculo nueva.
2. Crea o renombra las pestañas exactamente como `Inventario`, `Ventas` y `Usuarios`.
3. Importa cada CSV en su pestaña correspondiente, o abre `farmapos-online.xml` en Excel y luego subelo a Google Drive.
4. Publica nuevamente el Apps Script usando esa hoja de calculo.
5. En el sistema, actualiza la URL del Web App si cambió.

Notas importantes:

- Los encabezados deben quedar exactamente iguales a los de la plantilla.
- La hoja `Usuarios` es obligatoria para iniciar sesion.
- La hoja `Ventas` puede empezar con una sola fila de ejemplo o quedar solo con encabezados.
- En `Inventario`, `activo` debe ser `SI` o `NO`.
- En `Usuarios`, `Estado` debe ser `ACTIVO` o `SI` para permitir acceso.
- En `Ventas`, `items_json` debe guardar un JSON valido de los productos vendidos.
