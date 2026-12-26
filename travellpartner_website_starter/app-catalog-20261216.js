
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

const ordered = document.body.classList.contains("ty-home") ? [...packages] : [...packages].sort((a, b) => {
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
        ? `<img ${window.TPImages ? TPImages.markup(p.image_url, "(max-width:700px) 90vw, (max-width:1100px) 45vw, 360px") : `src="${esc(p.image_url)}"`} alt="${esc(p.title)}" loading="lazy" decoding="async">`
        : `<div class="package-image-placeholder">TRAVEL<br>YARO</div>`;

    const priceHTML = Number.isFinite(displayPrice)
      ? `
        ${hasDiscount
          ? `<div class="old-price">${formatPrice(price)}</div>`
          : ""}
        <div class="price">${formatPrice(displayPrice)}</div>`
      : `<div class="price">Price on request</div>`;

    const message =
      `Hello Travellpartner, I am interested in ${p.title}. Please share details.`;

    if (document.body.classList.contains("ty-home")) {
      return `<article class="card ty-package-card">
        <a class="card-image" href="package.html?id=${encodeURIComponent(p.id)}" aria-label="View ${esc(p.title)}">${image}</a>
        <div class="card-body">
          <div class="ty-package-title"><h3><a href="package.html?id=${encodeURIComponent(p.id)}">${esc(p.destination || p.title)}</a></h3><span class="ty-duration">${esc(p.duration || "Custom")}</span></div>
          <p class="ty-package-name">${esc(p.title)}</p>
          <div class="card-bottom"><div class="ty-price-line"><span>From</span>${priceHTML}</div><a class="ty-card-arrow" href="package.html?id=${encodeURIComponent(p.id)}" aria-label="View ${esc(p.title)}">→</a></div>
        </div>
      </article>`;
    }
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
// Other is an enquiry action, not a catalogue destination.
const OTHER_DESTINATION_VALUE = "__other_destination__";
const OTHER_DESTINATION_LABEL = "Other destination";
const OTHER_ENQUIRY_LABEL = "Other (enter destination)";

function updateCustomDestinationSearch() {
  const search = document.querySelector(".tp-search form");
  const button = search?.querySelector("button");
  if (!button) return;
  if (!button.dataset.standardSearchLabel) button.dataset.standardSearchLabel = button.textContent;
  button.textContent = search.elements.destination?.value === OTHER_DESTINATION_VALUE
    ? "Request custom trip →"
    : button.dataset.standardSearchLabel;
}

function openCustomDestinationEnquiry(search, fromSidebar = false) {
  const enquiry = document.getElementById("enquiryForm");
  const destination = enquiry?.elements.destination;
  if (!destination) return;

  // Carry over the trip preferences without submitting anything.
  for (const name of ["month", "travellers"]) {
    const value = search?.elements[name]?.value;
    if (value && enquiry.elements[name]) enquiry.elements[name].value = value;
  }
  const duration = (fromSidebar && document.getElementById("tp-duration")?.value)
    ? document.getElementById("tp-duration") : search?.elements.duration;
  const message = enquiry.elements.message;
  if (duration?.value && message) {
    const label = duration.selectedOptions[0]?.textContent || duration.value;
    const line = "Preferred duration: " + label;
    const lines = message.value.split("\n").filter(item => !item.startsWith("Preferred duration:"));
    message.value = [...lines, line].filter(item => item.trim()).join("\n");
  }

  // If the guest previously selected a listed destination, ask for the new one.
  // Preserve any custom destination they have already typed.
  const listed = [...(document.getElementById("tp-destinations")?.options || [])];
  if (listed.some(option => option.value.toLowerCase() === destination.value.trim().toLowerCase()) ||
      destination.value === OTHER_DESTINATION_VALUE) destination.value = "";
  destination.placeholder = "Enter your preferred destination";
  document.getElementById("contact")?.scrollIntoView({ block: "start" });
  destination.focus({ preventScroll: true });
}

function setupCustomDestinationEnquiries() {
  const search = document.querySelector(".tp-search form");
  if (search?.elements.destination) {
    search.elements.destination.addEventListener("change", updateCustomDestinationSearch);
    search.addEventListener("submit", event => {
      if (search.elements.destination.value !== OTHER_DESTINATION_VALUE) return;
      event.preventDefault();
      openCustomDestinationEnquiry(search);
    });
    updateCustomDestinationSearch();
  }

  const filter = document.getElementById("tp-destination");
  if (filter) filter.addEventListener("change", () => {
    if (filter.value !== OTHER_DESTINATION_VALUE) return;
    // Reset the catalogue filter, then invite a custom enquiry.
    filter.value = "";
    openCustomDestinationEnquiry(search, true);
  });

  const destination = document.getElementById("enquiryForm")?.elements.destination;
  if (destination && document.getElementById("tp-destinations")) {
    const handleOther = () => {
      if (destination.value !== OTHER_ENQUIRY_LABEL) return;
      destination.value = "";
      destination.placeholder = "Enter your preferred destination";
      destination.focus();
    };
    destination.addEventListener("input", handleOther);
    destination.addEventListener("change", handleOther);
  }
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
    const isFilter = select.id === "tp-destination";
    select.replaceChildren(
      new Option(placeholder?.textContent || "All destinations", ""),
      ...names.map(name => new Option(name, name)),
      new Option(isFilter ? "Other destination (custom enquiry)" : OTHER_DESTINATION_LABEL, OTHER_DESTINATION_VALUE)
    );
    select.value = current === OTHER_DESTINATION_VALUE && !isFilter
      ? OTHER_DESTINATION_VALUE
      : available.get(current.trim().toLowerCase()) || "";
  }
  const list = document.getElementById("tp-destinations");
  if (list) list.replaceChildren(...names.map(name => new Option(name, name)), new Option(OTHER_ENQUIRY_LABEL, OTHER_ENQUIRY_LABEL));
  updateCustomDestinationSearch();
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
const travelYaroHome = homepage && document.body.classList.contains('ty-home');
const preferred = ["goa", "bali", "kashmir"];
const curated = [];
if (travelYaroHome) {
  for (const destination of preferred) {
    const matches = data.packages.filter(p => String(p.destination || "").trim().toLowerCase() === destination);
    const choice = matches.find(p => Number(p.featured) === 1) || matches.sort((a,b) => sellingPrice(a)-sellingPrice(b))[0];
    if (choice) curated.push(choice);
  }
  for (const p of [...featured, ...data.packages]) {
    if (curated.length >= 3) break;
    if (!curated.some(c => String(c.id) === String(p.id) || String(c.destination).toLowerCase() === String(p.destination).toLowerCase())) curated.push(p);
  }
}
const visible = travelYaroHome ? curated : homepage ? (featured.length ? featured : data.packages).slice(0,6) : data.packages;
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
  const opened = document.getElementById("nav").classList.toggle("open");
  document.querySelector(".menu").setAttribute("aria-expanded", String(opened));
});

document.querySelectorAll("nav a").forEach(link => {
  link.addEventListener("click", () => {
    document.getElementById("nav").classList.remove("open");
    document.querySelector(".menu").setAttribute("aria-expanded", "false");
  });
});

// Current year
document.getElementById("year").textContent =
  new Date().getFullYear();



function normalizeLeadDestination(value) {
  if (typeof value !== "string") return null;
  const destination = value.trim();
  const normalized = destination.toLowerCase().replace(/\s+/g, " ");
  const placeholders = ["other", "other destination", "other (enter destination)", "other destination (custom enquiry)", "__other_destination__", "anywhere", "all destinations", "any destination", "select destination", "choose destination", "not decided", "flexible"];
  return /\p{L}/u.test(destination) && !placeholders.includes(normalized) ? destination : null;
}

// Save the enquiry first; WhatsApp is an optional follow-up.
const enquiryForm = document.getElementById("enquiryForm");
if (enquiryForm) {
  const submit = enquiryForm.querySelector('button[type="submit"]');
  const note = enquiryForm.querySelector(".formnote");
  if (submit) submit.textContent = "Submit my enquiry";
  if (note) note.textContent = "By submitting, you agree that the TravelYaro team (Travellpartner) may contact you about this trip by phone or WhatsApp. You can also use our website travel assistant.";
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
    const destination = normalizeLeadDestination(enquiry.destination);
    if (!destination || destination.length > 150) {
      confirmation.textContent = "Please select or enter at least one destination (up to 150 characters).";
      enquiryForm.elements.namedItem("destination")?.focus();
      return;
    }
    enquiry.destination = destination;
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
      const message = ["Hello Travellpartner! I'd like to enquire about a holiday.", "Enquiry reference: " + (result.enquiryId || ""), "Name: " + enquiry.name, "Phone: " + enquiry.phone, "Destination: " + enquiry.destination, "Travel month: " + (enquiry.month || "Flexible"), "Travellers: " + enquiry.travellers, "Details: " + enquiry.message].join("\n");
      link.href = "#contact"; link.setAttribute("data-travel-chat","");
      
      confirmation.replaceChildren(msg,link);
    } catch(error) {
      confirmation.textContent = "Your enquiry could not be confirmed. Please try again. " + (error.message || "");
    } finally {
      if (submit) { submit.disabled = saved; submit.textContent = saved ? "Enquiry received" : "Submit my enquiry"; }
    }
  });
}

// Initialise enquiry actions and load live packages
setupCustomDestinationEnquiries();
window.travellpartnerPackages = [];
if (!grid.hidden && !grid.closest('[hidden]')) loadPackages();


