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
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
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
// ==========================================
// PUBLIC WEBSITE - ACTIVE PACKAGES API
// ==========================================

if (url.pathname === "/api/public/packages" && request.method === "GET") {
  try {
    if (!env.DB) {
      return cors(request, json({
        success: false,
        message: "Database connection is not configured"
      }, 500));
    }

    const result = await env.DB.prepare(`
      SELECT
        p.id,
        p.title,
        p.description,
        p.duration,
        p.price,
        p.offer_price,
        p.image_url,
        p.status,
        d.name AS destination
      FROM packages p
      LEFT JOIN destinations d ON p.destination_id = d.id
      WHERE lower(p.status) = 'active'
      ORDER BY p.id DESC
    `).all();

    return cors(request, json({
      success: true,
      packages: result.results || []
    }));

  } catch (error) {
    console.error("Public packages error:", error);

    return cors(request, json({
      success: false,
      message: "Unable to load holiday packages"
    }, 500));
  }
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
if (url.pathname === "/api/admin/packages" && request.method === "POST") {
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

    if (!env.DB) {
      return cors(request, json({
        success: false,
        message: "Database connection is not configured"
      }, 500));
    }

    const body = await request.json();

    const title = String(body.title || "").trim();
    const destination = String(body.destination || "").trim();
    const duration = String(body.duration || "").trim();
    const description = String(body.description || "").trim();
    const price = Number(body.price);
    const offerPrice = body.offerPrice === "" ||
      body.offerPrice === null ||
      body.offerPrice === undefined
        ? null
        : Number(body.offerPrice);
    const imageUrl = String(body.imageUrl || "").trim();

    if (!title || !destination || !duration ||
        !Number.isFinite(price) || price < 0 ||
        (offerPrice !== null &&
          (!Number.isFinite(offerPrice) || offerPrice < 0))) {
      return cors(request, json({
        success: false,
        message: "Please provide valid package details."
      }, 400));
    }

    if (
      imageUrl &&
      !imageUrl.startsWith(
        "https://raw.githubusercontent.com/kushalsin19-source/travellpartner-website-Copy/main/travellpartner_website_starter/images/"
      )
    ) {
      return cors(request, json({
        success: false,
        message: "Invalid package image URL."
      }, 400));
    }

    const slugify = value =>
      value.toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");

    const destinationSlug = slugify(destination);
    const packageSlug =
      slugify(title) + "-" + crypto.randomUUID().slice(0, 8);

    let destinationRow = await env.DB.prepare(
      "SELECT id FROM destinations WHERE lower(name) = lower(?) LIMIT 1"
    ).bind(destination).first();

    if (!destinationRow) {
      await env.DB.prepare(
        "INSERT INTO destinations (name, slug, status) VALUES (?, ?, 'draft')"
      ).bind(destination, destinationSlug).run();

      destinationRow = await env.DB.prepare(
        "SELECT id FROM destinations WHERE lower(name) = lower(?) LIMIT 1"
      ).bind(destination).first();
    }

    if (!destinationRow) {
      throw new Error("Unable to create or find destination.");
    }

    const saved = await env.DB.prepare(`
      INSERT INTO packages
      (destination_id, title, slug, description, duration,
       price, offer_price, image_url, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft')
    `).bind(
      destinationRow.id,
      title,
      packageSlug,
      description,
      duration,
      price,
      offerPrice,
      imageUrl || null
    ).run();

    return cors(request, json({
      success: true,
      message: "Package saved successfully as Draft.",
      packageId: saved.meta.last_row_id,
      status: "draft"
    }));

  } catch (error) {
    console.error("Package save error:", error);

    return cors(request, json({
      success: false,
      message: "Unable to save package.",
      detail: error?.message || String(error)
    }, 500));
  }
}
    
// ==========================================
// TRAVELLPARTNER PACKAGE MANAGEMENT API
// ==========================================

if (url.pathname === "/api/admin/packages" && request.method === "GET") {
  try {
    const auth = request.headers.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    const session = await verify(token, env.SESSION_SECRET || "");

    if (!session || session.sub !== "admin") {
      return cors(request, json({ success: false, message: "Unauthorized" }, 401));
    }

    const result = await env.DB.prepare(`
      SELECT
        p.id,
        p.title,
        p.slug,
        p.description,
        p.duration,
        p.price,
        p.offer_price,
        p.image_url,
        p.status,
        p.destination_id,
        d.name AS destination
      FROM packages p
      LEFT JOIN destinations d ON p.destination_id = d.id
      ORDER BY p.id DESC
    `).all();

    return cors(request, json({
      success: true,
      packages: result.results || []
    }));

  } catch (error) {
    return cors(request, json({
      success: false,
      message: "Unable to fetch packages",
      detail: error.message
    }, 500));
  }
}

// Edit package
const packageRoute = url.pathname.match(
  /^\/api\/admin\/packages\/(\d+)(?:\/(approve|unpublish))?$/
);

if (packageRoute) {
  try {
    const auth = request.headers.get("Authorization") || "";
    const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
    const session = await verify(token, env.SESSION_SECRET || "");

    if (!session || session.sub !== "admin") {
      return cors(request, json({ success: false, message: "Unauthorized" }, 401));
    }

    const id = Number(packageRoute[1]);
    const action = packageRoute[2] || null;

    const existing = await env.DB.prepare(
      "SELECT * FROM packages WHERE id = ?"
    ).bind(id).first();

    if (!existing) {
      return cors(request, json({
        success: false,
        message: "Package not found"
      }, 404));
    }

    // Approve package
    if (action === "approve" && request.method === "POST") {
      await env.DB.prepare(
        "UPDATE packages SET status = 'active' WHERE id = ?"
      ).bind(id).run();

      return cors(request, json({
        success: true,
        message: "Package approved and published"
      }));
    }

    // Unpublish package
    if (action === "unpublish" && request.method === "POST") {
      await env.DB.prepare(
        "UPDATE packages SET status = 'draft' WHERE id = ?"
      ).bind(id).run();

      return cors(request, json({
        success: true,
        message: "Package unpublished successfully"
      }));
    }

    // Delete package
    if (!action && request.method === "DELETE") {
      await env.DB.prepare(
        "DELETE FROM packages WHERE id = ?"
      ).bind(id).run();

      return cors(request, json({
        success: true,
        message: "Package deleted successfully"
      }));
    }

    // Update package details
    if (!action && request.method === "PUT") {
      const body = await request.json();

      const title = String(body.title || "").trim();
      const destination = String(body.destination || "").trim();
      const duration = String(body.duration || "").trim();
      const description = String(body.description || "").trim();
      const price = Number(body.price);

      const offerPrice =
        body.offerPrice === "" ||
        body.offerPrice === null ||
        body.offerPrice === undefined
          ? null
          : Number(body.offerPrice);

      const imageUrl = body.imageUrl === undefined
        ? existing.image_url
        : String(body.imageUrl || "").trim();

      if (
        !title || !destination || !duration ||
        !Number.isFinite(price) || price < 0 ||
        (offerPrice !== null &&
          (!Number.isFinite(offerPrice) || offerPrice < 0))
      ) {
        return cors(request, json({
          success: false,
          message: "Invalid package details"
        }, 400));
      }

      const imagePrefix =
        "https://raw.githubusercontent.com/kushalsin19-source/travellpartner-website-Copy/main/travellpartner_website_starter/images/";

      if (imageUrl && !imageUrl.startsWith(imagePrefix)) {
        return cors(request, json({
          success: false,
          message: "Invalid package image URL"
        }, 400));
      }

      const slugify = value =>
        value.toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");

      let destinationRow = await env.DB.prepare(
        "SELECT id FROM destinations WHERE lower(name) = lower(?) LIMIT 1"
      ).bind(destination).first();

      if (!destinationRow) {
        await env.DB.prepare(
          "INSERT INTO destinations (name, slug, status) VALUES (?, ?, 'draft')"
        ).bind(destination, slugify(destination)).run();

        destinationRow = await env.DB.prepare(
          "SELECT id FROM destinations WHERE lower(name) = lower(?) LIMIT 1"
        ).bind(destination).first();
      }

      if (!destinationRow) {
        throw new Error("Unable to find destination");
      }

      const newSlug =
        slugify(title) + "-" + crypto.randomUUID().slice(0, 8);

      await env.DB.prepare(`
        UPDATE packages
        SET destination_id = ?,
            title = ?,
            slug = ?,
            description = ?,
            duration = ?,
            price = ?,
            offer_price = ?,
            image_url = ?
        WHERE id = ?
      `).bind(
        destinationRow.id,
        title,
        newSlug,
        description,
        duration,
        price,
        offerPrice,
        imageUrl || null,
        id
      ).run();

      return cors(request, json({
        success: true,
        message: "Package updated successfully"
      }));
    }

    return cors(request, json({
      success: false,
      message: "Method not allowed"
    }, 405));

  } catch (error) {
    console.error("Package management error:", error);

    return cors(request, json({
      success: false,
      message: "Package management failed",
      detail: error.message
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
