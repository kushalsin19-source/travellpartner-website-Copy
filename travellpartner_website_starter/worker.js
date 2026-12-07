const allowedOrigins = [   "https://admin.travellpartner.in",   "https://travellpartner-website-copy.pages.dev" ];

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...headers
    }
  });
}


function cors(request, response) {
  const origin = request.headers.get("Origin");
  const headers = new Headers(response.headers);

  if (allowedOrigins.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    headers.set("Vary", "Origin");
  }

  return new Response(response.body, {
    status: response.status,
    headers
  });
}

function encode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decode(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  return Uint8Array.from(atob(padded), c => c.charCodeAt(0));
}

async function sign(payload, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const data = encode(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(data)
  );

  return data + "." + encode(new Uint8Array(signature));
}

async function verify(token, secret) {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return null;

    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      decode(parts[1]),
      new TextEncoder().encode(parts[0])
    );

    if (!valid) return null;

    const payload = JSON.parse(
      new TextDecoder().decode(decode(parts[0]))
    );

    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return cors(request, new Response(null, { status: 204 }));
    }

    if (url.pathname === "/api/health") {
      return cors(request, json({
        success: true,
        message: "Travellpartner API is running"
      }));
    }

    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      try {
        if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
          return cors(request, json({
            success: false,
            message: "Authentication configuration incomplete"
          }, 500));
        }

        const body = await request.json();

        if (
          typeof body.email !== "string" ||
          typeof body.password !== "string" ||
          body.email.length > 254 ||
          body.password.length > 256
        ) {
          return cors(request, json({
            success: false,
            message: "Invalid login details"
          }, 400));
        }

        if (
          body.email.trim().toLowerCase() !== env.ADMIN_EMAIL.trim().toLowerCase() ||
          body.password !== env.ADMIN_PASSWORD
        ) {
          return cors(request, json({
            success: false,
            message: "Invalid email or password"
          }, 401));
        }

        const now = Math.floor(Date.now() / 1000);
        const token = await sign({
          sub: "admin",
          iat: now,
          exp: now + 3600
        }, env.SESSION_SECRET);

        return cors(request, json({
          success: true,
          message: "Login successful",
          token,
          expiresIn: 3600
        }));
      } catch {
        return cors(request, json({
          success: false,
          message: "Unable to process login"
        }, 400));
      }
    }

    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const auth = request.headers.get("Authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
      const session = await verify(token, env.SESSION_SECRET || "");

      if (!session || session.sub !== "admin") {
        return cors(request, json({
          success: false,
          message: "Unauthorized"
        }, 401));
      }

      return cors(request, json({
        success: true,
        authenticated: true
      }));
    }

    
if (url.pathname === "/api/admin/upload-image" && request.method === "POST") {
  try {
    const auth = request.headers.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    const session = await verify(token, env.SESSION_SECRET || "");

    if (!session || session.sub !== "admin") {
      return cors(request, json({
        success: false,
        message: "Unauthorized"
      }, 401));
    }

    if (!env.GITHUB_TOKEN) {
      return cors(request, json({
        success: false,
        message: "GitHub upload is not configured"
      }, 500));
    }

    const body = await request.json();
    const allowedTypes = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp"
    };

    if (!allowedTypes[body.mimeType] ||
        typeof body.data !== "string" ||
        body.data.length > 4_200_000 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) {
      return cors(request, json({
        success: false,
        message: "Invalid image. Use JPG, PNG or WebP up to 3 MB."
      }, 400));
    }

    const filename = `${crypto.randomUUID()}.${allowedTypes[body.mimeType]}`;
    const path = `travellpartner_website_starter/images/${filename}`;

    const githubResponse = await fetch(
      `https://api.github.com/repos/kushalsin19-source/travellpartner-website-Copy/contents/${path}`,
      {
        method: "PUT",
        headers: {
  "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
  "Accept": "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "Content-Type": "application/json",
  "User-Agent": "Travellpartner-Admin-Image-Uploader"
        },
        body: JSON.stringify({
          message: `Upload travel package image ${filename}`,
          content: body.data,
          branch: "main"
        })
      }
    );

     const responseText = await githubResponse.text();  let result; try {   result = JSON.parse(responseText); } catch {   result = { message: responseText.slice(0, 500) }; }

    if (!githubResponse.ok) {
      return cors(request, json({
        success: false,
        message: "GitHub upload failed",
        detail: result.message || "Please check repository permissions."
      }, 502));
    }

    return cors(request, json({
      success: true,
      message: "Image uploaded successfully",
      imageUrl: result.content.download_url,
      path
    }));

} catch (error) {
  console.error("Travellpartner image upload error:", error);

  return cors(request, json({
    success: false,
    message: "Image upload failed",
    detail: error?.message || String(error)
  }, 500));
}
}

return cors(request, json({
  success: true,
  message: "Travellpartner Admin API"
}));
;
  }
};
