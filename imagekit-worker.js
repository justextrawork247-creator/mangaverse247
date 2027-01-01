const ALLOWED_ORIGIN = "https://justextrawork247-creator.github.io";
const IMAGEKIT_PUBLIC_KEY = "public_h0duI8gVWlmVvG1za3A8tkyFD3c=";

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

async function signToken(secret, token) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(token));
  return [...new Uint8Array(signature)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const headers = cors(origin);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({ ok: true, service: "Mangaverse 247 image upload" }, { headers });
    }
    if (request.method !== "POST" || url.pathname !== "/upload") {
      return Response.json({ error: "Not found" }, { status: 404, headers });
    }
    if (origin !== ALLOWED_ORIGIN) {
      return Response.json({ error: "Origin not allowed" }, { status: 403, headers });
    }
    try {
      const form = await request.formData();
      const password = String(form.get("uploadPassword") || "");
      const file = form.get("file");
      const fileName = String(form.get("fileName") || "manga-page.jpg");
      const folder = String(form.get("folder") || "/mangaverse247/mahabharat");
      if (!env.MANGAVERSE_UPLOAD_PASSWORD || password !== env.MANGAVERSE_UPLOAD_PASSWORD) {
        return Response.json({ error: "Upload password is incorrect." }, { status: 401, headers });
      }
      if (!(file instanceof File)) {
        return Response.json({ error: "No image file was received." }, { status: 400, headers });
      }
      if (!file.type.startsWith("image/")) {
        return Response.json({ error: "Only image files can be uploaded." }, { status: 415, headers });
      }
      if (file.size > 20 * 1024 * 1024) {
        return Response.json({ error: "Each page must be 20 MB or smaller." }, { status: 413, headers });
      }
      if (!env.IMAGEKIT_PRIVATE_KEY) {
        return Response.json({ error: "ImageKit private key is not configured." }, { status: 500, headers });
      }
      const token = crypto.randomUUID();
      const expire = Math.floor(Date.now() / 1000) + 30 * 60;
      const signature = await signToken(env.IMAGEKIT_PRIVATE_KEY, token + String(expire));
      const upload = new FormData();
      upload.append("file", file, fileName);
      upload.append("fileName", fileName);
      upload.append("folder", folder);
      upload.append("publicKey", IMAGEKIT_PUBLIC_KEY);
      upload.append("token", token);
      upload.append("expire", String(expire));
      upload.append("signature", signature);
      const response = await fetch("https://upload.imagekit.io/api/v1/files/upload", {
        method: "POST",
        body: upload
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return Response.json({ error: data.message || "ImageKit upload failed." }, { status: response.status, headers });
      }
      return Response.json({ url: data.url, fileId: data.fileId, name: data.name }, { headers });
    } catch (error) {
      return Response.json({ error: error.message || "Upload failed." }, { status: 500, headers });
    }
  }
};