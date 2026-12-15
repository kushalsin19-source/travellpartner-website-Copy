const destinationCatalog = {
  "kashmir": {
    "name": "Kashmir",
    "region": "India",
    "subtitle": "Mountain valleys, tranquil lakes and Himalayan escapes.",
    "description": "Discover Srinagar's lakes, alpine meadows and mountain scenery.",
    "season": "April–October for sightseeing; winter for snow",
    "duration": "5–7 days",
    "style": "Couples, families, nature lovers",
    "highlights": [
      "Srinagar",
      "Gulmarg",
      "Pahalgam"
    ],
    "image": "https://upload.wikimedia.org/wikipedia/commons/5/5e/Landscape_reflection_in_Dal_Lake%2C_Srinagar%2C_Kashmir%2C_India.jpg"
  },
  "switzerland": {
    "name": "Switzerland",
    "region": "Europe",
    "subtitle": "Alpine villages, scenic rail journeys and mountain panoramas.",
    "description": "Explore lakeside towns, mountain railways and spectacular Alpine scenery.",
    "season": "June–September for hiking; winter for skiing",
    "duration": "7–10 days",
    "style": "Couples, families, scenic journeys",
    "highlights": [
      "Lucerne",
      "Interlaken",
      "Zermatt"
    ],
    "image": ""
  },
  "bali": {
    "name": "Bali",
    "region": "Indonesia",
    "subtitle": "Island temples, tropical landscapes and peaceful retreats.",
    "description": "Discover rice terraces, coastal sunsets and Balinese culture.",
    "season": "April–October",
    "duration": "5–7 days",
    "style": "Couples, wellness, families",
    "highlights": [
      "Ubud",
      "Uluwatu",
      "Tanah Lot"
    ],
    "image": "https://images.unsplash.com/photo-1537996194471-e657df975ab4?auto=format&fit=crop&w=900&q=85"
  },
  "kerala": {
    "name": "Kerala",
    "region": "India",
    "subtitle": "Quiet backwaters, lush hills and coastal escapes.",
    "description": "Explore tea gardens, houseboat journeys and tropical beaches.",
    "season": "October–March",
    "duration": "5–8 days",
    "style": "Families, couples, nature lovers",
    "highlights": [
      "Munnar",
      "Alappuzha",
      "Kovalam"
    ],
    "image": "https://images.unsplash.com/photo-1602216056096-3b40cc0c9944?auto=format&fit=crop&w=900&q=85"
  },
  "dubai": {
    "name": "Dubai",
    "region": "United Arab Emirates",
    "subtitle": "City skylines, desert adventures and memorable experiences.",
    "description": "Discover modern architecture, waterfront districts and desert landscapes.",
    "season": "November–March",
    "duration": "4–6 days",
    "style": "Families, couples, city breaks",
    "highlights": [
      "Downtown Dubai",
      "Dubai Marina",
      "Desert safari"
    ],
    "image": "https://images.unsplash.com/photo-1512453979798-5ea266f8880c?auto=format&fit=crop&w=900&q=85"
  }
};
const attractionDescriptions = {"Srinagar":"Glide across Dal Lake and explore gardens and traditional houseboats.","Gulmarg":"Mountain meadows, gondola rides and seasonal snow.","Pahalgam":"Riverside walks and scenic Himalayan valleys.","Lucerne":"Lakeside promenades and historic bridges.","Interlaken":"A gateway to Alpine lakes and mountain excursions.","Zermatt":"Mountain village scenery beneath the Matterhorn.","Ubud":"Rice terraces, local arts and cultural experiences.","Uluwatu":"Clifftop temples and ocean sunsets.","Tanah Lot":"A striking coastal temple and sunset views.","Munnar":"Rolling tea gardens and misty hill landscapes.","Alappuzha":"Houseboat journeys through palm-lined backwaters.","Kovalam":"Relaxed beach days and coastal scenery.","Downtown Dubai":"Landmark architecture and city attractions.","Dubai Marina":"Waterfront promenades and skyline views.","Desert safari":"Dune landscapes and desert experiences."};
const destinationKey = (new URLSearchParams(location.search).get("name") || "").trim().toLowerCase();
const selectedDestination = Object.hasOwn(destinationCatalog, destinationKey) ? destinationCatalog[destinationKey] : null;
window.travellpartnerDestination = selectedDestination ? selectedDestination.name : "";
function setDestinationText(id, value) { document.getElementById(id).textContent = value; }
if (selectedDestination) {
  const d = selectedDestination;
  document.title = d.name + " Holiday Packages | Travellpartner";
  document.querySelector('meta[name="description"]').content = d.description;
  for (const [id,value] of Object.entries({destinationRegion:d.region.toUpperCase(),destinationTitle:"Explore "+d.name,destinationSubtitle:d.subtitle,breadcrumbDestination:d.name,overviewDestination:d.name,destinationDescription:d.description,destinationSeason:d.season,destinationDuration:d.duration,destinationTravelStyle:d.style,packageDestination:d.name})) setDestinationText(id,value);
  if (d.image) document.getElementById("destinationHero").style.backgroundImage = 'linear-gradient(90deg,rgba(8,30,48,.86),rgba(8,30,48,.25)),url("' + d.image + '")';
  d.highlights.forEach(name => { const card=document.createElement("article"); const title=document.createElement("h3"); title.textContent=name; const description=document.createElement("p"); description.textContent=attractionDescriptions[name] || ""; const number=document.createElement("span"); number.className="dp-attraction-number"; number.textContent=String(d.highlights.indexOf(name)+1).padStart(2,"0"); card.append(number,title,description); document.getElementById("attractionGrid").append(card); });
  document.querySelector('[name="destination"]').value=d.name;
} else {
  setDestinationText("destinationTitle","Choose your next destination");
  setDestinationText("destinationSubtitle","Browse our destinations or contact us for a custom holiday.");
  setDestinationText("breadcrumbDestination","Explore");
  document.getElementById("destinationOverview").hidden=true;
  document.getElementById("destinationAttractions").hidden=true;
  document.getElementById("packages").hidden=true;
  document.querySelector('.dp-hero .goldbutton').href="index.html#destinations";
}
