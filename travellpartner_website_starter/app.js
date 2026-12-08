
const PHONE = "919899278644";
const API_URL = "https://travellpartner-admin-api.kushalsin19.workers.dev/api/public/packages";

const grid = document.getElementById("packageGrid");

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function formatPrice(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "Price on request";

  return "₹" + new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0
  }).format(amount);
}

function render(packages) {
  if (!packages.length) {
    grid.innerHTML = "<p class='package-message'>New holiday packages are coming soon. Contact us to plan a custom holiday.</p>";
    return;
  }

  grid.innerHTML = packages.map(p => {
    const price = Number(p.price);
    const offerPrice = p.offer_price === null || p.offer_price === ""
      ? null
      : Number(p.offer_price);

    const hasDiscount = Number.isFinite(price) &&
      Number.isFinite(offerPrice) &&
      offerPrice >= 0 &&
      offerPrice < price;

    const displayPrice = hasDiscount ? offerPrice : price;

    const image = typeof p.image_url === "string" &&
      p.image_url.startsWith("https://raw.githubusercontent.com/kushalsin19-source/travellpartner-website-Copy/")
        ? `<img src="${esc(p.image_url)}" alt="${esc(p.title)}" loading="lazy">`
        : `<div class="package-image-placeholder">TRAVELL<br>PARTNER</div>`;

    const priceHTML = Number.isFinite(displayPrice)
      ? `${hasDiscount ? `<div class="old-price">${formatPrice(price)}</div>` : ""}<div class="price">${formatPrice(displayPrice)}</div>`
      : `<div class="price">Price on request</div>`;

    const message = `Hello Travellpartner, I am interested in ${p.title}. Please share details.`;

    return `
      <article class="card">
        <div class="card-image">
          ${image}
          <span class="category">HOLIDAY PACKAGE</span>
        </div>
        <div class="card-body">
          <div class="meta">${esc(p.destination || "India")} · ${esc(p.duration || "Custom duration")}</div>
          <h3>${esc(p.title)}</h3>
          <p class="card-desc">${esc(p.description || "Contact us for complete package details.")}</p>
          <div class="card-bottom">
            <div>
              <div class="price-label">STARTING FROM / PERSON</div>
              ${priceHTML}
            </div>
            <a class="enquire" target="_blank" rel="noopener"
              href="https://wa.me/${PHONE}?text=${encodeURIComponent(message)}">
              ENQUIRE ↗
            </a>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

async function loadPackages() {
  grid.innerHTML = "<p class='package-message'>Loading holiday packages...</p>";

  try {
    const response = await fetch(API_URL, {
      method: "GET",
      headers: { "Accept": "application/json" }
    });

    if (!response.ok) {
      throw new Error("Unable to load packages.");
    }

    const data = await response.json();

    if (!data.success || !Array.isArray(data.packages)) {
      throw new Error("Invalid package data.");
    }

    window.travellpartnerPackages = data.packages;
    render(data.packages);

  } catch (error) {
    console.error("Package loading error:", error);
    grid.innerHTML = `
      <p class="package-message">
        Our holiday packages are temporarily unavailable.
        Please contact us on WhatsApp for assistance.
      </p>
    `;
  }
}

// Category filters will be connected when package categories
// are added to the admin panel and database.
document.querySelectorAll("[data-filter]").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-filter]").forEach(item => {
      item.classList.remove("active");
    });

    button.classList.add("active");

    const filter = button.dataset.filter;

    if (filter === "All") {
      render(window.travellpartnerPackages || []);
    } else {
      grid.innerHTML = `
        <p class="package-message">
          Category filters will be available soon.
          Please explore all holidays or contact our team.
        </p>
      `;
    }
  });
});

// Mobile navigation
document.querySelector(".menu").addEventListener("click", () => {
  document.getElementById("nav").classList.toggle("open");
});

document.querySelectorAll("nav a").forEach(link => {
  link.addEventListener("click", () => {
    document.getElementById("nav").classList.remove("open");
  });
});

// Current year
document.getElementById("year").textContent =
  new Date().getFullYear();

// WhatsApp enquiry form
document.getElementById("enquiryForm").addEventListener("submit", event => {
  event.preventDefault();

  const form = new FormData(event.currentTarget);

  const message = `Hello Travellpartner! I'd like to enquire about a holiday.
Name: ${form.get("name")}
Phone: ${form.get("phone")}
Destination: ${form.get("destination") || "Not decided"}
Travel month: ${form.get("month") || "Flexible"}
Travellers: ${form.get("travellers")}
Details: ${form.get("message") || "None"}`;

  window.open(
    `https://wa.me/${PHONE}?text=${encodeURIComponent(message)}`,
    "_blank",
    "noopener"
  );
});

// Load live packages from Cloudflare D1
window.travellpartnerPackages = [];
loadPackages();
