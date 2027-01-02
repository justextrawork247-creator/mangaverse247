const ALLOWED_ORIGIN = "https://justextrawork247-creator.github.io";
const IMAGEKIT_PUBLIC_KEY = "public_h0duI8gVWlmVvG1za3A8tkyFD3c=";

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin === ALLOWED_ORIGIN ? ALLOWED_ORIGIN : ALLOWED_ORIGIN,
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

const FIREBASE_PROJECT_ID = "mangaverse247-admin";
const ADMIN_EMAILS = new Set(["justextrawork247@gmail.com", "lavishkhosla757@gmail.com"]);
const FIREBASE_JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

function decodeBase64UrlJson(part) {
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
function decodeBase64UrlBytes(part) {
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
async function verifyFirebaseIdToken(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Malformed token");
  const header = decodeBase64UrlJson(parts[0]);
  const claims = decodeBase64UrlJson(parts[1]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("Unsupported token");
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== FIREBASE_PROJECT_ID ||
      claims.iss !== "https://securetoken.google.com/" + FIREBASE_PROJECT_ID ||
      typeof claims.sub !== "string" || !claims.sub ||
      typeof claims.exp !== "number" || claims.exp < now - 30 ||
      typeof claims.iat !== "number" || claims.iat > now + 60 ||
      typeof claims.auth_time !== "number" || claims.auth_time > now + 60) {
    throw new Error("Invalid token claims");
  }
  const keyResponse = await fetch(FIREBASE_JWKS_URL, { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!keyResponse.ok) throw new Error("Could not load signing keys");
  const keySet = await keyResponse.json();
  const jwk = Array.isArray(keySet.keys) ? keySet.keys.find(key => key.kid === header.kid && key.kty === "RSA") : null;
  if (!jwk) throw new Error("Unknown signing key");
  const publicKey = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const verified = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, decodeBase64UrlBytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!verified) throw new Error("Bad token signature");
  if (claims.email_verified !== true || !ADMIN_EMAILS.has(String(claims.email || "").toLowerCase()) ||
      !claims.firebase || claims.firebase.sign_in_provider !== "google.com") {
    throw new Error("Account is not allowed");
  }
  return claims;
}
async function requireAuthorizedAdmin(request, headers) {
  const authorization = request.headers.get("Authorization") || "";
  const match = authorization.match(/^Bearer\\s+(.+)$/i);
  if (!match) return Response.json({ error: "Google sign-in required. Sign in with an approved Gmail account." }, { status: 401, headers });
  try {
    await verifyFirebaseIdToken(match[1]);
    return null;
  } catch (_) {
    return Response.json({ error: "Google sign-in expired, invalid, or not authorized. Sign in with one of the approved Gmail accounts." }, { status: 403, headers });
  }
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


async function githubJson(env, path, value) {
  const token = env.GITHUB_TOKEN;
  if (!token) throw new Error("GitHub token is not configured in Cloudflare Worker secret GITHUB_TOKEN.");
  const base = "https://api.github.com/repos/justextrawork247-creator/mangaverse247/contents/";
  const url = base + path.split("/").map(encodeURIComponent).join("/") + "?ref=main";
  const headers = { "Accept":"application/vnd.github+json", "Authorization":"Bearer "+token, "X-GitHub-Api-Version":"2022-11-28", "Content-Type":"application/json", "User-Agent":"Mangaverse247-Cloudflare-Worker" };
  const get = await fetch(url, { headers });
  let sha = null, current = {};
  if (get.status === 200) { const item = await get.json(); sha = item.sha; current = JSON.parse(decodeURIComponent(escape(atob((item.content||"").replaceAll(" ","").replaceAll("\n","").replaceAll("\r",""))))); }
  else if (get.status !== 404) { const detail = await get.text(); throw new Error("GitHub read failed ("+get.status+"): "+detail.slice(0,700)); }
  if (value === undefined) return current;
  const body = { message:"Update Mangaverse manga page manifest", content:btoa(unescape(encodeURIComponent(JSON.stringify(value)))), branch:"main" };
  if (sha) body.sha = sha;
  const put = await fetch(base + path.split("/").map(encodeURIComponent).join("/"), { method:"PUT", headers, body:JSON.stringify(body) });
  if (!put.ok) { const detail = await put.text(); throw new Error("GitHub save failed ("+put.status+"): "+detail.slice(0,700)); }
  return true;
}
function validManifestPath(p) {
  return typeof p === "string" && /^manga-pages\/mahabharat\/volume-[0-9]+\/subvolume-[0-9]+-[0-9]+\/pages[.]json$/.test(p);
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

    const protectedPaths = new Set(["/publish-site", "/read-manifests", "/save-manifests", "/delete-page", "/upload"]);
    if (request.method === "POST" && protectedPaths.has(url.pathname)) {
      const authFailure = await requireAuthorizedAdmin(request, headers);
      if (authFailure) return authFailure;
    }
    if (request.method === "POST" && url.pathname === "/publish-site") {
      if (origin !== ALLOWED_ORIGIN) return Response.json({ error:"Origin not allowed" }, { status:403, headers });
      try {
        const body = await request.json();
        if (!env.MANGAVERSE_UPLOAD_PASSWORD || body.uploadPassword !== env.MANGAVERSE_UPLOAD_PASSWORD) return Response.json({ error:"Upload password is incorrect." }, { status:401, headers });
        if (!body.config || typeof body.config !== "object" || !Array.isArray(body.assets)) return Response.json({ error:"Website data is invalid." }, { status:400, headers });
        if (body.assets.length > 100) return Response.json({ error:"Too many image files in one publish." }, { status:413, headers });
        const token = env.GITHUB_TOKEN;
        if (!token) throw new Error("GitHub publishing is not configured in the secure service.");
        const api = "https://api.github.com/repos/justextrawork247-creator/mangaverse247";
        const ghHeaders = { "Accept":"application/vnd.github+json", "Authorization":"Bearer "+token, "X-GitHub-Api-Version":"2022-11-28", "Content-Type":"application/json", "User-Agent":"Mangaverse247-Cloudflare-Worker" };
        const refRes = await fetch(api+"/git/ref/heads/main", { headers:ghHeaders });
        if (!refRes.ok) throw new Error("GitHub branch read failed ("+refRes.status+").");
        const headSha = (await refRes.json()).object.sha;
        const commitRes = await fetch(api+"/git/commits/"+headSha, { headers:ghHeaders });
        if (!commitRes.ok) throw new Error("GitHub commit read failed ("+commitRes.status+").");
        const baseTree = (await commitRes.json()).tree.sha;
        const treeItems = [];
        const configJson = JSON.stringify(body.config);
        const configBlobRes = await fetch(api+"/git/blobs", { method:"POST", headers:ghHeaders, body:JSON.stringify({content:configJson,encoding:"utf-8"}) });
        if (!configBlobRes.ok) throw new Error("Could not prepare website settings ("+configBlobRes.status+").");
        treeItems.push({path:"site-config.json",mode:"100644",type:"blob",sha:(await configBlobRes.json()).sha});
        for (const asset of body.assets) {
          if (!asset || typeof asset.path !== "string" || !/^site-assets\/admin\/[a-zA-Z0-9._-]+$/.test(asset.path) || typeof asset.content !== "string" || !/^[A-Za-z0-9+/=]+$/.test(asset.content)) throw new Error("An image asset is invalid.");
          const blobRes = await fetch(api+"/git/blobs", { method:"POST", headers:ghHeaders, body:JSON.stringify({content:asset.content,encoding:"base64"}) });
          if (!blobRes.ok) throw new Error("Could not upload an image asset ("+blobRes.status+").");
          treeItems.push({path:asset.path,mode:"100644",type:"blob",sha:(await blobRes.json()).sha});
        }
        const treeRes = await fetch(api+"/git/trees", { method:"POST", headers:ghHeaders, body:JSON.stringify({base_tree:baseTree,tree:treeItems}) });
        if (!treeRes.ok) throw new Error("Could not prepare publish commit ("+treeRes.status+").");
        const treeSha = (await treeRes.json()).sha;
        const newCommitRes = await fetch(api+"/git/commits", { method:"POST", headers:ghHeaders, body:JSON.stringify({message:"Publish Mangaverse 247 website settings",tree:treeSha,parents:[headSha]}) });
        if (!newCommitRes.ok) throw new Error("Could not create publish commit ("+newCommitRes.status+").");
        const newCommitSha = (await newCommitRes.json()).sha;
        const updateRefRes = await fetch(api+"/git/refs/heads/main", { method:"PATCH", headers:ghHeaders, body:JSON.stringify({sha:newCommitSha}) });
        if (!updateRefRes.ok) throw new Error("Could not publish website ("+updateRefRes.status+").");
        return Response.json({ok:true,assets:body.assets.length}, {headers});
      } catch (error) {
        return Response.json({error:error.message || "Website publish failed."}, {status:500,headers});
      }
    }
    if (request.method === "POST" && (url.pathname === "/read-manifests" || url.pathname === "/save-manifests")) {
      if (origin !== ALLOWED_ORIGIN) return Response.json({ error:"Origin not allowed" }, { status:403, headers });
      try {
        const body = await request.json();
        if (!env.MANGAVERSE_UPLOAD_PASSWORD || body.uploadPassword !== env.MANGAVERSE_UPLOAD_PASSWORD) return Response.json({ error:"Upload password is incorrect." }, { status:401, headers });
        if (!validManifestPath(body.manifestPath) || body.indexPath !== "manga-index.json") return Response.json({ error:"Invalid manga manifest path." }, { status:400, headers });
        if (url.pathname === "/read-manifests") {
          const [manifest,index] = await Promise.all([githubJson(env,body.manifestPath),githubJson(env,body.indexPath)]);
          return Response.json({ manifest, index }, { headers });
        }
        if (!body.manifest || !Array.isArray(body.manifest.pages) || !body.index || typeof body.index !== "object") return Response.json({ error:"Manifest data is invalid." }, { status:400, headers });
        await githubJson(env,body.manifestPath,body.manifest);
        await githubJson(env,body.indexPath,body.index);
        return Response.json({ ok:true }, { headers });
      } catch (error) {
        return Response.json({ error:error.message || "Manifest operation failed." }, { status:500, headers });
      }
    }
    if (request.method === "POST" && url.pathname === "/delete-page") {
      if (origin !== ALLOWED_ORIGIN) return Response.json({ error:"Origin not allowed" }, { status:403, headers });
      try {
        const body = await request.json();
        if (!env.MANGAVERSE_UPLOAD_PASSWORD || body.uploadPassword !== env.MANGAVERSE_UPLOAD_PASSWORD) return Response.json({ error:"Upload password is incorrect." }, { status:401, headers });
        if (!validManifestPath(body.manifestPath) || body.indexPath !== "manga-index.json" || !Number.isInteger(body.pageNo) || body.pageNo < 1) return Response.json({ error:"Invalid page deletion request." }, { status:400, headers });
        const manifest = await githubJson(env, body.manifestPath);
        if (!Array.isArray(manifest.pages)) manifest.pages = [];
        const position = manifest.pages.findIndex(p => Number(p.page) === body.pageNo);
        if (position < 0) return Response.json({ error:"That page is not in the saved list. Refresh the page list." }, { status:404, headers });
        const target = manifest.pages[position];
        if (target.fileId) {
          if (!env.IMAGEKIT_PRIVATE_KEY) return Response.json({ error:"ImageKit private key is not configured. Page was not deleted." }, { status:500, headers });
          const auth = "Basic " + btoa(env.IMAGEKIT_PRIVATE_KEY + ":");
          const removed = await fetch("https://api.imagekit.io/v1/files/" + encodeURIComponent(target.fileId), {
            method:"DELETE",
            headers:{ "Authorization":auth, "User-Agent":"Mangaverse247-Cloudflare-Worker" }
          });
          if (!removed.ok && removed.status !== 404) {
            const detail = await removed.text();
            throw new Error("ImageKit delete failed ("+removed.status+"): "+detail.slice(0,500));
          }
        }
        manifest.pages.splice(position, 1);
        manifest.pages.forEach((p,i) => { p.page = i + 1; });
        const index = await githubJson(env, body.indexPath);
        const parts = body.manifestPath.match(/volume-([0-9]+)\/subvolume-([0-9]+)-([0-9]+)\/pages[.]json$/);
        const book = "Mahabharat", vol = parts[1], sub = parts[3];
        index[book] = index[book] || {};
        index[book][vol] = index[book][vol] || {};
        index[book][vol][sub] = manifest.pages.length;
        await githubJson(env, body.manifestPath, manifest);
        await githubJson(env, body.indexPath, index);
        return Response.json({ ok:true, remaining:manifest.pages.length }, { headers });
      } catch (error) {
        return Response.json({ error:error.message || "Page deletion failed." }, { status:500, headers });
      }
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