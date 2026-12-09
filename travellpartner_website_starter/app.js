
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

// Render packages on the homepage
function render(packages) {
  if (!packages.length) {
    grid.innerHTML = `
      <p class="package-message">
        No packages found in this category.
        Contact us to plan a customised holiday.
      </p>`;
    return;
  }

  grid.innerHTML = packages.map(p => {
    const price = Number(p.price);

    const offerPrice =
      p.offer_price === null || p.offer_price === ""
        ? null
        : Number(p.offer_price);

    const hasDiscount =
      Number.isFinite(price) &&
      Number.isFinite(offerPrice) &&
      offerPrice >= 0 &&
      offerPrice < price;

    const displayPrice = hasDiscount ? offerPrice : price;

    const image =
      typeof p.image_url === "string" &&
      p.image_url.startsWith(
        "https://raw.githubusercontent.com/kushalsin19-source/travellpartner-website-Copy/"
      )
        ? `<img src="${esc(p.image_url)}" alt="${esc(p.title)}" loading="lazy">`
        : `<div class="package-image-placeholder">TRAVELL<br>PARTNER</div>`;

    const priceHTML = Number.isFinite(displayPrice)
      ? `
        ${hasDiscount
          ? `<div class="old-price">${formatPrice(price)}</div>`
          : ""}
        <div class="price">${formatPrice(displayPrice)}</div>`
      : `<div class="price">Price on request</div>`;

    const message =
      `Hello Travellpartner, I am interested in ${p.title}. Please share details.`;

    return `
      <article class="card">
        <div class="card-image">
          ${image}
          <span class="category">${esc(p.category || "HOLIDAY PACKAGE")}</span>
        </div>

        <div class="card-body">
          <div class="meta">
            ${esc(p.destination || "India")} ·
            ${esc(p.duration || "Custom duration")}
          </div>

          <h3>${esc(p.title)}</h3>

          <p class="card-desc">
            ${esc(p.description || "Contact us for complete package details.")}
          </p>

          <div class="card-bottom">
            <div>
              <div class="price-label">STARTING FROM / PERSON</div>
              ${priceHTML}
            </div>

            <a class="enquire"
              target="_blank"
              rel="noopener"
              href="https://wa.me/${PHONE}?text=${encodeURIComponent(message)}">
              ENQUIRE ↗
            </a>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

// Connect homepage category filters
function setupFilters() {
  const buttons = document.querySelectorAll("[data-filter]");

  buttons.forEach(button => {
    button.addEventListener("click", () => {
      buttons.forEach(item => item.classList.remove("active"));
      button.classList.add("active");

      const filter = button.dataset.filter;
      const allPackages = window.travellpartnerPackages || [];

      let filteredPackages;

      if (filter === "All") {
        filteredPackages = allPackages;
      } else {
        filteredPackages = allPackages.filter(p =>
          String(p.category || "").toLowerCase() === filter.toLowerCase()
        );
      }

      render(filteredPackages);
    });
  });
}

// Load live packages from Cloudflare D1
async function loadPackages() {
  grid.innerHTML =
    "<p class='package-message'>Loading holiday packages...</p>";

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

    // Reset to All holidays when packages load
    const buttons = document.querySelectorAll("[data-filter]");
    buttons.forEach(button => {
      button.classList.toggle("active", button.dataset.filter === "All");
    });

    render(data.packages);

  } catch (error) {
    console.error("Package loading error:", error);

    grid.innerHTML = `
      <p class="package-message">
        Our holiday packages are temporarily unavailable.
        Please contact us on WhatsApp for assistance.
      </p>`;
  }
}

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



// WhatsApp enquiry form - Save to database and open WhatsApp
document.getElementById("enquiryForm").addEventListener("submit", async event => {
  event.preventDefault();

  const form = new FormData(event.currentTarget);

  const enquiry = {
    name: form.get("name"),
    phone: form.get("phone"),
    destination: form.get("destination") || "",
    month: form.get("month") || "",
    travellers: form.get("travellers") || "",
    message: form.get("message") || ""
  };

  const whatsappMessage = `Hello Travellpartner! I'd like to enquire about a holiday.
Name: ${enquiry.name}
Phone: ${enquiry.phone}
Destination: ${enquiry.destination || "Not decided"}
Travel month: ${enquiry.month || "Flexible"}
Travellers: ${enquiry.travellers}
Details: ${enquiry.message || "None"}`;

  // Open a blank tab immediately to avoid popup blocking
  const whatsappWindow = window.open("about:blank", "_blank");

  const submitButton = event.currentTarget.querySelector(
    'button[type="submit"]'
  );

  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = "Submitting enquiry...";
  }

  try {
    const response = await fetch(
      "https://travellpartner-admin-api.kushalsin19.workers.dev/api/public/enquiries",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify(enquiry)
      }
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Unable to save enquiry.");
    }

    const whatsappURL =
      `https://wa.me/${PHONE}?text=${encodeURIComponent(whatsappMessage)}`;

    if (whatsappWindow && !whatsappWindow.closed) {
      whatsappWindow.location.href = whatsappURL;
    } else {
      window.location.href = whatsappURL;
    }

  } catch (error) {
    if (whatsappWindow && !whatsappWindow.closed) {
      whatsappWindow.close();
    }

    console.error("Enquiry submission error:", error);

    alert(
      "Sorry, your enquiry could not be saved. Please try again. " +
      (error.message || "")
    );

  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = "Send enquiry on WhatsApp ↗";
    }
  }
});

// Initialise filters and load packages
window.travellpartnerPackages = [];
setupFilters();
loadPackages();
