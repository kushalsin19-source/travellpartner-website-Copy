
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
function hotelCategory(p) {
  const title = String(p.title || "");
  const description = String(p.description || "");

  const match =
    title.match(/\b(Budget|Economy|Premium|Luxury)\b/i) ||
    description.match(/\b(Budget|Economy|Premium|Luxury)\s+rate\b/i);

  return match
    ? match[1].toUpperCase()
    : "HOLIDAY PACKAGE";
}

function sellingPrice(p) {
  const price = Number(p.price);
  const offer = Number(p.offer_price);

  if (p.price == null || p.price === "" ||
      !Number.isFinite(price) || price <= 0) {
    return Infinity;
  }

  if (Number.isFinite(offer) &&
      offer > 0 && offer < price) {
    return offer;
  }

  return price;
}
function formatPrice(value) {
  if (value === null || value === undefined || value === "") return "Price on request";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "Price on request";

  return "₹" + new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0
  }).format(amount);
}


// Use a numeric night count rather than a text comparison; unknown durations go last.
function packageNights(duration) {
  const text = String(duration || "");
  const nights = text.match(/(\d+)\s*n(?:ights?)?(?=\W|\d|$)/i);
  if (nights) return Number(nights[1]);
  const days = text.match(/(\d+)\s*d(?:ays?)?(?=\W|\d|$)/i);
  return days ? Math.max(0, Number(days[1]) - 1) : null;
}

function comparePackageDuration(a, b, longestFirst = false) {
  const an = packageNights(a.duration), bn = packageNights(b.duration);
  if (an === null || bn === null) {
    if (an === bn) return String(a.title || "").localeCompare(String(b.title || ""));
    return an === null ? 1 : -1;
  }
  return (longestFirst ? bn - an : an - bn)
    || String(a.title || "").localeCompare(String(b.title || ""));
}

// Add short stays to both existing duration filters and expose a sort choice.
function setupDurationControls() {
  const durationFilter = document.getElementById("tp-duration");
  const searchDuration = document.querySelector('.tp-search select[name="duration"]');
  for (const select of [durationFilter, searchDuration]) {
    if (!select || [...select.options].some(option => option.value === "0-1")) continue;
    const option = new Option("0–1 nights", "0-1");
    select.add(option, select.options[1] || null);
  }
  if (!durationFilter || document.getElementById("tp-sort")) return;
  const label = document.createElement("label");
  label.textContent = "Sort by";
  const sort = document.createElement("select");
  sort.id = "tp-sort";
  sort.add(new Option("Price: Low to high", "price-asc"));
sort.add(new Option("Price: High to low", "price-desc"));
sort.add(new Option("Shortest duration first", "shortest"));
sort.add(new Option("Longest duration first", "longest"));
sort.value = "price-asc";
  label.append(sort);
  durationFilter.closest("aside")?.append(label);
  sort.addEventListener("change", () => {
    if (window.tpApplyFilters) window.tpApplyFilters();
  });
}
setupDurationControls();

// Render packages on the homepage
function render(packages) {
  if (!packages.length) {
    grid.innerHTML = `
      <p class="package-message">
        No packages are currently available for this destination.
        <a href="#contact" data-plan>Request a customised holiday →</a>
      </p>`;
    return;
  }

  const sortMode =
  document.getElementById("tp-sort")?.value || "price-asc";

const ordered = [...packages].sort((a, b) => {
  if (sortMode === "shortest" || sortMode === "longest") {
    return comparePackageDuration(a, b, sortMode === "longest");
  }

  const ap = sellingPrice(a);
  const bp = sellingPrice(b);

  if (ap === bp) return String(a.title).localeCompare(String(b.title));
  if (!Number.isFinite(ap)) return 1;
  if (!Number.isFinite(bp)) return -1;

  return sortMode === "price-desc" ? bp - ap : ap - bp;
});
  grid.innerHTML = ordered.map(p => {
    const price = p.price == null || p.price === "" ? NaN : Number(p.price);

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
      (p.image_url.startsWith("https://raw.githubusercontent.com/kushalsin19-source/travellpartner-website-Copy/") || p.image_url === "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d7/Kanchenjunga_as_seen_from_Gangtok.jpg/960px-Kanchenjunga_as_seen_from_Gangtok.jpg")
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
          <span class="category ${hotelCategory(p).toLowerCase().replaceAll(" ", "-")}">${esc(hotelCategory(p))}</span>
        </div>

        <div class="card-body">
          <div class="meta">
            ${esc(p.destination || "India")} ·
            ${esc(p.duration || "Custom duration")}
          </div>

          <h3><a href="package.html?id=${encodeURIComponent(p.id)}">${esc(p.title)}</a></h3>

          <p class="card-desc">
            ${esc(p.description || "Contact us for complete package details.")}
          </p>

          <div class="card-bottom">
            <div>
              <div class="price-label">STARTING FROM</div>
              ${priceHTML}
            </div>

            <a class="enquire"
              href="package.html?id=${encodeURIComponent(p.id)}">
              VIEW PACKAGE ↗
            </a>
          </div>
        </div>
      </article>
    `;
  }).join("");
}

// Connect homepage category filters

// Generate automatic destination filters
function setupFilters() {
  const filterContainer =
    document.getElementById("destinationFilters");

  if (!filterContainer) return;

  const allPackages =
    window.travellpartnerPackages || [];

  const destinationMap = new Map();

  allPackages.forEach(p => {
    const destination =
      String(p.destination || "").trim();

    if (destination) {
      const key = destination.toLowerCase();

      if (!destinationMap.has(key)) {
        destinationMap.set(key, destination);
      }
    }
  });

  const destinations = [...destinationMap.values()]
    .sort((a, b) => a.localeCompare(b));

  filterContainer.innerHTML = "";

  function addFilter(label, value, isActive = false) {
    const button = document.createElement("button");

    button.type = "button";
    button.textContent = label;
    button.dataset.filter = value;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", String(isActive));

    button.addEventListener("click", () => {
      filterContainer.querySelectorAll("button")
        .forEach(item => {
          item.classList.remove("active");
          item.setAttribute("aria-pressed", "false");
        });

      button.classList.add("active");
      button.setAttribute("aria-pressed", "true");

      const packages =
        window.travellpartnerPackages || [];

      const filteredPackages = value === "All"
        ? packages
        : packages.filter(p =>
            String(p.destination || "")
              .trim()
              .toLowerCase() === value.toLowerCase()
          );

      render(filteredPackages);
    });

    filterContainer.appendChild(button);
  }

  addFilter("All Holidays", "All", true);

  destinations.forEach(destination => {
    addFilter(destination, destination);
  });
}
// Populate destination choices from the full active public catalogue (not just featured cards).
function refreshDestinationChoices(packages) {
  const available = new Map();
  for (const p of packages) {
    const name = String(p?.destination || "").trim();
    const key = name.toLowerCase();
    if (name && !available.has(key)) available.set(key, name);
  }
  const names = [...available.values()].sort((a, b) => a.localeCompare(b));
  const requested = new URLSearchParams(window.location.search).get("destination") || "";
  for (const select of document.querySelectorAll('.tp-search select[name="destination"], #tp-destination')) {
    const current = select.value || requested;
    const placeholder = [...select.options].find(option => option.value === "");
    select.replaceChildren(
      new Option(placeholder?.textContent || "All destinations", ""),
      ...names.map(name => new Option(name, name))
    );
    select.value = available.get(current.trim().toLowerCase()) || "";
  }
  const list = document.getElementById("tp-destinations");
  if (list) list.replaceChildren(...names.map(name => new Option(name, name)));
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

    
// Use all active packages to populate search and enquiry destination choices.
refreshDestinationChoices(data.packages);
const homepage = !!document.getElementById('destinationFilters') && !window.travellpartnerDestination && !window.tpApplyFilters;
const featured = data.packages.filter(p => Number(p.featured) === 1);
const visible = homepage ? (featured.length ? featured : data.packages).slice(0,6) : data.packages;
window.travellpartnerPackages = visible;

// Generate destination filters from live packages
setupFilters();
if (window.tpApplyFilters) { window.tpApplyFilters(); return; }

// Display all packages initially
render(window.travellpartnerDestination
  ? data.packages.filter(p => String(p.destination || "").trim().toLowerCase() === window.travellpartnerDestination.toLowerCase())
  : visible);

  } catch (error) {
    console.error("Package loading error:", error);

    grid.innerHTML = `
      <p class="package-message">
        Our holiday packages are temporarily unavailable.
        Please use our website travel assistant for assistance.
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



// Save the enquiry first; WhatsApp is an optional follow-up.
const enquiryForm = document.getElementById("enquiryForm");
if (enquiryForm) {
  const submit = enquiryForm.querySelector('button[type="submit"]');
  const note = enquiryForm.querySelector(".formnote");
  if (submit) submit.textContent = "Submit my enquiry";
  if (note) note.textContent = "By submitting, you agree that Travellpartner may contact you about this trip by phone or WhatsApp. You can also use our website travel assistant.";
  const confirmation = document.createElement("div");
  confirmation.setAttribute("role","status");
  confirmation.style.cssText = "margin-top:16px;line-height:1.6";
  enquiryForm.append(confirmation);
  let saved = false;
  enquiryForm.addEventListener("input", () => {
    if (saved) { saved = false; confirmation.replaceChildren(); if(submit) submit.disabled = false; }
  });
  enquiryForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (saved || (submit && submit.disabled)) return;
    const form = new FormData(enquiryForm);
    const enquiry = Object.fromEntries(["name","phone","destination","month","travellers","message"].map(k=>[k,String(form.get(k)||"").trim()]));
    if (submit) { submit.disabled = true; submit.textContent = "Saving enquiry…"; }
    confirmation.textContent = "";
    try {
      const response = await fetch("https://travellpartner-admin-api.kushalsin19.workers.dev/api/public/enquiries", {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(enquiry)
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || "Unable to save enquiry.");
      saved = true;
      window.tpTrack?.("generate_lead");
      const msg = document.createElement("p");
      msg.textContent = "Thank you! Your enquiry has been received" + (result.enquiryId ? " (reference #" + result.enquiryId + ")" : "") + ". Our team can contact you about your holiday. You may also continue in our website travel chat.";
      const link = document.createElement("a");
      link.className = "button darkbutton";
      link.style.width = "100%";
      link.textContent = "Continue in travel chat (optional) ↗";
      const message = ["Hello Travellpartner! I'd like to enquire about a holiday.", "Enquiry reference: " + (result.enquiryId || ""), "Name: " + enquiry.name, "Phone: " + enquiry.phone, "Destination: " + (enquiry.destination || "Not decided"), "Travel month: " + (enquiry.month || "Flexible"), "Travellers: " + enquiry.travellers, "Details: " + enquiry.message].join("\n");
      link.href = "#contact"; link.setAttribute("data-travel-chat","");
      
      confirmation.replaceChildren(msg,link);
    } catch(error) {
      confirmation.textContent = "Your enquiry could not be confirmed. Please try again. " + (error.message || "");
    } finally {
      if (submit) { submit.disabled = saved; submit.textContent = saved ? "Enquiry received" : "Submit my enquiry"; }
    }
  });
}

// Initialise and load live packages
window.travellpartnerPackages = [];
if (!grid.hidden && !grid.closest('[hidden]')) loadPackages();

