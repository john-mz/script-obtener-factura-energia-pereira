# Descargador de facturas EEP

Script en Node.js para descargar facturas desde `https://energia.eep.com.co/copiafactura`.
El script usa Gemini por REST para leer el CAPTCHA, consulta la factura por numero de matricula y guarda el PDF dentro de la carpeta `facturas/`.

## Requisitos

- Node.js 18 o superior
- Una API key de Gemini

No requiere instalar dependencias de npm porque usa APIs nativas de Node.js.

## Configuracion

1. Crea un archivo `.env` en la raiz de este proyecto.
2. Agrega tu API key de Gemini:

```env
GEMINI_API_KEY=tu_api_key_de_gemini
```

Puedes usar `.env.example` como plantilla.

El archivo `.env` esta ignorado por Git y no debe subirse al repositorio.

## Uso

Ejecuta el script pasando el numero de matricula:

```bash
npm start -- NUMERO_MATRICULA
```

Tambien puedes ejecutarlo directamente con Node:

```bash
node index.js NUMERO_MATRICULA
```

Si la descarga es exitosa, el archivo se guarda en:

```text
facturas/facturaNUMERO_MATRICULA.pdf
```

La carpeta `facturas/` se crea automaticamente si no existe.

## Scripts disponibles

```bash
npm start -- <matricula>
```

Ejecuta el descargador.

```bash
npm test
```

Valida la sintaxis de `index.js` con `node --check`.

## Validacion

Para verificar el script sin descargar una factura:

```bash
npm test
```

Para probar una descarga real:

```bash
npm start -- NUMERO_MATRICULA
```

Una ejecucion exitosa muestra una salida similar a:

```text
--- Attempt 1/3 ---
Captcha code: 9d86g
HTTP 200, Content-Type: application/x-download, Size: 206293
Saved: facturas/factura2031950.pdf (206,293 bytes)
Done!
```

## Estructura

```text
my-node-app/
├── index.js
├── package.json
├── README.md
├── .env.example
├── .gitignore
└── facturas/
```

## Variables de entorno

| Variable | Descripcion |
| --- | --- |
| `GEMINI_API_KEY` | API key usada para llamar a Gemini y resolver el CAPTCHA. |

## Notas

- El script reintenta hasta 3 veces si falla el CAPTCHA, la respuesta HTTP o si el contenido recibido no es un PDF.
- Los archivos generados en `facturas/` estan ignorados por Git.
- La API key nunca debe quedar escrita directamente en `index.js`.
# script-obtener-factura-energia-pereira
