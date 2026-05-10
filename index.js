#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");

const BASE_URL = "https://energia.eep.com.co/copiafactura";
const MAX_RETRIES = 3;
const MODEL = "gemini-2.5-flash";

function loadEnv(filePath = path.join(__dirname, ".env")) {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || !line.includes("=")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    const key = line.slice(0, separatorIndex).trim();
    const value = line
      .slice(separatorIndex + 1)
      .trim()
      .replace(/^["']|["']$/g, "");

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function parseArgs(argv) {
  const [matricula] = argv;
  if (!matricula || matricula === "-h" || matricula === "--help") {
    console.log("Usage: node index.js <matricula>");
    console.log("Example: node index.js 2031950");
    process.exit(matricula ? 0 : 1);
  }

  return { matricula };
}

class CookieSession {
  constructor() {
    this.cookies = new Map();
    this.userAgent = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36";
  }

  get cookieHeader() {
    return Array.from(this.cookies.entries())
      .map(([key, value]) => `${key}=${value}`)
      .join("; ");
  }

  storeCookies(headers) {
    const setCookie = typeof headers.getSetCookie === "function"
      ? headers.getSetCookie()
      : [];

    for (const cookie of setCookie) {
      const [pair] = cookie.split(";");
      const separatorIndex = pair.indexOf("=");
      if (separatorIndex === -1) {
        continue;
      }

      const key = pair.slice(0, separatorIndex).trim();
      const value = pair.slice(separatorIndex + 1).trim();
      if (key) {
        this.cookies.set(key, value);
      }
    }
  }

  async fetch(url, options = {}) {
    const headers = new Headers(options.headers || {});
    headers.set("User-Agent", this.userAgent);

    if (this.cookieHeader) {
      headers.set("Cookie", this.cookieHeader);
    }

    const response = await fetch(url, {
      ...options,
      headers,
    });

    this.storeCookies(response.headers);
    return response;
  }
}

async function extractCaptchaCode(imageBuffer, mimeType, apiKey) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              inlineData: {
                mimeType,
                data: imageBuffer.toString("base64"),
              },
            },
            {
              text: "Extract only the 5 alphanumeric characters shown in this CAPTCHA image. Return only the characters with no spaces or explanation.",
            },
          ],
        },
      ],
    }),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const message = body?.error?.message || `Gemini HTTP ${response.status}`;
    throw new Error(message);
  }

  const text = body?.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("Gemini did not return a CAPTCHA code.");
  }

  return text;
}

async function getCaptchaCode(session, apiKey) {
  await session.fetch(`${BASE_URL}/`);

  const captchaResponse = await session.fetch(
    `${BASE_URL}/CaptchaSecurityImages.php?width=300&height=60&characters=5`,
  );

  if (!captchaResponse.ok) {
    throw new Error(`CAPTCHA HTTP ${captchaResponse.status}`);
  }

  const contentType = captchaResponse.headers.get("content-type") || "image/jpeg";
  const imageBuffer = Buffer.from(await captchaResponse.arrayBuffer());

  return extractCaptchaCode(imageBuffer, contentType.split(";")[0], apiKey);
}

async function submitForm(session, matricula, securityCode) {
  return session.fetch(`${BASE_URL}/procesar_factura.php`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      num_cuenta: matricula,
      security_code: securityCode,
      btEnvia: "Generar+factura",
    }),
  });
}

function getOutputExtension(response, content) {
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("pdf") || content.subarray(0, 4).equals(Buffer.from("%PDF"))) {
    return ".pdf";
  }
  if (contentType.includes("zip")) {
    return ".zip";
  }
  if (contentType.includes("octet-stream")) {
    return ".bin";
  }
  return "";
}

function saveFile(matricula, response, content) {
  const extension = getOutputExtension(response, content);
  const filename = `factura${matricula}${extension}`;
  const outputDir = path.join(process.cwd(), "facturas");
  const outputPath = path.join(outputDir, filename);

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputPath, content);
  console.log(`Saved: ${path.join("facturas", filename)} (${content.length.toLocaleString("en-US")} bytes)`);
}

async function run() {
  loadEnv();

  const { matricula } = parseArgs(process.argv.slice(2));
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("Missing GEMINI_API_KEY. Create a .env file with GEMINI_API_KEY=your_api_key.");
    process.exit(1);
  }

  const session = new CookieSession();

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    console.log(`--- Attempt ${attempt}/${MAX_RETRIES} ---`);

    try {
      const code = await getCaptchaCode(session, apiKey);
      console.log(`Captcha code: ${code}`);

      if (code.length < 4) {
        console.log("Captcha code too short, retrying...");
        continue;
      }

      const response = await submitForm(session, matricula, code);
      const content = Buffer.from(await response.arrayBuffer());
      console.log(
        `HTTP ${response.status}, Content-Type: ${response.headers.get("content-type")}, Size: ${content.length}`,
      );

      if (response.status !== 200) {
        console.log("Bad HTTP status, retrying...");
        continue;
      }

      if (content.length < 1000) {
        console.log("Response too small, retrying...");
        continue;
      }

      if (!content.subarray(0, 4).equals(Buffer.from("%PDF"))) {
        console.log("Response is not a PDF, retrying...");
        continue;
      }

      saveFile(matricula, response, content);
      console.log("Done!");
      return;
    } catch (error) {
      console.log(`Error: ${error.message}`);
      if (attempt < MAX_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  console.log("All retries exhausted.");
  process.exit(1);
}

run();
