// ── Config ────────────────────────────────────────────────────
const GOV_API =
	"https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records";
const PREFS_KEY = "cp_prefs";
const PAGE_SIZE = 10;

const FUELS = {
	gazole_prix: "Gazole",
	sp95_prix: "SP95",
	e10_prix: "SP95-E10",
	sp98_prix: "SP98",
	e85_prix: "E85",
	gplc_prix: "GPL",
};
const FUEL_MAJ = {
	gazole_prix: "gazole_maj",
	sp95_prix: "sp95_maj",
	e10_prix: "e10_maj",
	sp98_prix: "sp98_maj",
	e85_prix: "e85_maj",
	gplc_prix: "gplc_maj",
};
const FUEL_RUPTURE = {
	gazole_prix: "gazole_rupture_type",
	sp95_prix: "sp95_rupture_type",
	e10_prix: "e10_rupture_type",
	sp98_prix: "sp98_rupture_type",
	e85_prix: "e85_rupture_type",
	gplc_prix: "gplc_rupture_type",
};
const HTTP_ERRORS = {
	400: "Requête invalide. Essayez de modifier les paramètres de recherche.",
	401: "Accès non autorisé à l'API gouvernementale.",
	403: "Accès refusé à l'API gouvernementale.",
	404: "Service introuvable. L'API gouvernementale est peut-être temporairement indisponible.",
	429: "Trop de requêtes envoyées. Patientez quelques secondes avant de relancer la recherche.",
	500: "Erreur interne du serveur gouvernemental. Réessayez dans quelques instants.",
	502: "Le service gouvernemental est temporairement indisponible (Bad Gateway).",
	503: "Le service gouvernemental est en maintenance. Réessayez plus tard.",
	504: "Le service gouvernemental ne répond pas (timeout). Réessayez dans quelques instants.",
};

// ── State ─────────────────────────────────────────────────────
let resolvedPos = null;
let map = null;
let markers = [];
let radiusCircle = null;
let userMarker = null;
let activeMarkerId = null;
let autocompleteAbort = null;
let allStations = []; // tous les résultats en mémoire
let currentFuel = null; // carburant actif pour le "afficher plus"
let displayedCount = PAGE_SIZE;

// ── DOM refs ──────────────────────────────────────────────────
const locationInput = document.getElementById("location-input");
const autocompleteList = document.getElementById("autocomplete-list");
const btnLocate = document.getElementById("btn-locate");
const geolocTag = document.getElementById("geoloc-tag");
const geolocClear = document.getElementById("geoloc-clear");
const fuelSelect = document.getElementById("fuel");
const radiusSelect = document.getElementById("radius");
const radiusCustomWrap = document.getElementById("radius-custom-wrap");
const radiusCustomInput = document.getElementById("radius-custom");
const freshnessSelect = document.getElementById("freshness");
const btnSearch = document.getElementById("btn-search");
const btnLabel = document.getElementById("btn-label");
const btnSpinner = document.getElementById("btn-spinner");
const btnShare = document.getElementById("btn-share");
const statusMsg = document.getElementById("status-msg");
const mapSection = document.getElementById("map-section");
const resultsSection = document.getElementById("results-section");
const resultsCount = document.getElementById("results-count");
const stationList = document.getElementById("station-list");

// Écouteurs pour auto-refresh
fuelSelect.addEventListener("change", debounce(search, 500));
radiusSelect.addEventListener("change", debounce(search, 500));
radiusCustomInput.addEventListener("input", debounce(search, 500));
freshnessSelect.addEventListener("change", debounce(search, 500));
locationInput.addEventListener("input", debounce(search, 500));

// ── Hamburger menu ────────────────────────────────────────────
const btnHamburger = document.getElementById("btn-hamburger");
const headerNav = document.getElementById("header-nav");

btnHamburger?.addEventListener("click", () => {
	const isOpen = headerNav.classList.toggle("open");
	btnHamburger.setAttribute("aria-expanded", String(isOpen));
});
document.addEventListener("click", (e) => {
	if (!e.target.closest(".app-header")) {
		headerNav?.classList.remove("open");
		btnHamburger?.setAttribute("aria-expanded", "false");
	}
});
headerNav?.querySelectorAll(".nav-link").forEach((link) => {
	link.addEventListener("click", () => {
		headerNav.classList.remove("open");
		btnHamburger?.setAttribute("aria-expanded", "false");
	});
});

// ── Init ──────────────────────────────────────────────────────
(function init() {
	const prefs = loadPrefs();
	const params = new URLSearchParams(location.search);

	radiusCustomWrap.style.display = "none";

	if (prefs.fuel) fuelSelect.value = prefs.fuel;

	if (prefs.radius) {
		const opt = [...radiusSelect.options].find((o) => o.value === prefs.radius);
		if (opt) {
			radiusSelect.value = prefs.radius;
		} else {
			radiusSelect.value = "custom";
			radiusCustomInput.value = prefs.radius;
			radiusCustomWrap.style.display = "flex";
		}
	}

	if (prefs.freshness) freshnessSelect.value = prefs.freshness;

	if (params.has("lat") && params.has("lon")) {
		const sharedPos = {
			lat: parseFloat(params.get("lat")),
			lon: parseFloat(params.get("lon")),
			label: params.get("label") || "Position partagée",
		};
		if (params.has("fuel")) fuelSelect.value = params.get("fuel");
		if (params.has("freshness"))
			freshnessSelect.value = params.get("freshness");
		if (params.has("radius")) {
			const r = params.get("radius");
			const opt = [...radiusSelect.options].find((o) => o.value === r);
			if (opt) {
				radiusSelect.value = r;
			} else {
				radiusSelect.value = "custom";
				radiusCustomInput.value = r;
				radiusCustomWrap.style.display = "flex";
			}
		}
		setResolvedPos(sharedPos, false);
		locationInput.value = sharedPos.label;
		history.replaceState({}, "", location.pathname);
		search();
	} else if (prefs.pos) {
		setResolvedPos(prefs.pos, false);
		locationInput.value = prefs.pos.label;
		search();
	} else {
		const paris = { lat: 48.8566, lon: 2.3522, label: "Paris" };
		setResolvedPos(paris, false);
		locationInput.value = paris.label;
		savePrefs({ ...prefs, pos: paris });
		search();
	}
})();

// ── Prefs ─────────────────────────────────────────────────────
function loadPrefs() {
	try {
		return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
	} catch {
		return {};
	}
}
function savePrefs(p) {
	localStorage.setItem(PREFS_KEY, JSON.stringify(p));
}

// ── Rayon custom ──────────────────────────────────────────────
radiusSelect.addEventListener("change", () => {
	const isCustom = radiusSelect.value === "custom";
	radiusCustomWrap.style.display = isCustom ? "flex" : "none";
	if (isCustom) radiusCustomInput.focus();
});

function getRadius() {
	if (radiusSelect.value === "custom") {
		const v = parseInt(radiusCustomInput.value, 10);
		return Number.isFinite(v) && v >= 1 && v <= 500 ? String(v) : "10";
	}
	return radiusSelect.value;
}

// ── Coords helper ─────────────────────────────────────────────
function getCoords(s) {
	if (s.geom?.coordinates?.length === 2) {
		return { lat: s.geom.coordinates[1], lon: s.geom.coordinates[0] };
	}
	let lat = parseFloat(s.latitude);
	let lon = parseFloat(s.longitude);
	if (Math.abs(lat) > 1000) lat /= 100000;
	if (Math.abs(lon) > 1000) lon /= 100000;
	return { lat, lon };
}

// ── Position ──────────────────────────────────────────────────
function setResolvedPos(pos, fromGPS = false) {
	resolvedPos = pos;
	btnSearch.disabled = false;
	if (fromGPS) {
		locationInput.value = "";
		locationInput.placeholder = "Position GPS active";
		locationInput.disabled = true;
		geolocTag.classList.remove("hidden");
		btnLocate.classList.add("active");
	}
}

function clearGeolocPos() {
	resolvedPos = null;
	locationInput.value = "";
	locationInput.placeholder = "Ex : Paris, Trélazé, 49800…";
	locationInput.disabled = false;
	geolocTag.classList.add("hidden");
	btnLocate.classList.remove("active");
	btnSearch.disabled = true;
	locationInput.focus();
	const prefs = loadPrefs();
	delete prefs.pos;
	savePrefs(prefs);
}
geolocClear.addEventListener("click", clearGeolocPos);

// ── Géolocalisation ───────────────────────────────────────────
btnLocate.addEventListener("click", () => {
	if (!("geolocation" in navigator)) {
		showStatus(
			"La géolocalisation n'est pas supportée par votre navigateur.",
			"error",
		);
		return;
	}
	btnLocate.classList.add("loading");
	showStatus("Récupération de votre position…", "info");
	navigator.geolocation.getCurrentPosition(
		(pos) => {
			btnLocate.classList.remove("loading");
			hideStatus();
			setResolvedPos(
				{
					lat: pos.coords.latitude,
					lon: pos.coords.longitude,
					label: "Position GPS",
				},
				true,
			);
		},
		(err) => {
			btnLocate.classList.remove("loading");
			const msgs = {
				1: "Accès à la position refusé. Autorisez la géolocalisation dans les réglages de votre navigateur.",
				2: "Position indisponible. Vérifiez que le GPS est activé sur votre appareil.",
				3: "Délai de localisation dépassé. Réessayez ou saisissez votre ville manuellement.",
			};
			showStatus(
				msgs[err.code] || "Erreur de géolocalisation inconnue.",
				"error",
			);
		},
		{ enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
	);
});

// ── Autocomplétion ────────────────────────────────────────────
locationInput.addEventListener("input", debounce(onLocationInput, 300));
locationInput.addEventListener("keydown", onAutocompleteKeydown);
document.addEventListener("click", (e) => {
	if (!e.target.closest(".autocomplete-wrapper")) closeAutocomplete();
});

async function onLocationInput() {
	const q = locationInput.value.trim();
	if (q.length < 2) {
		closeAutocomplete();
		btnSearch.disabled = true;
		resolvedPos = null;
		return;
	}
	if (autocompleteAbort) autocompleteAbort.abort();
	autocompleteAbort = new AbortController();
	try {
		const res = await fetch(
			`https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&type=municipality&limit=6&autocomplete=1`,
			{ signal: autocompleteAbort.signal },
		);
		const data = await res.json();
		renderAutocomplete(data.features || []);
	} catch (e) {
		if (e.name !== "AbortError") closeAutocomplete();
	}
}

function renderAutocomplete(features) {
	if (!features.length) {
		closeAutocomplete();
		return;
	}
	autocompleteList.innerHTML = features
		.map((f, i) => {
			const { label, postcode, city } = f.properties;
			const [lon, lat] = f.geometry.coordinates;
			return `<li role="option" tabindex="-1"
      data-lat="${lat}" data-lon="${lon}" data-label="${label}" data-index="${i}">
      <span class="ac-name">${city || label}</span>
      <span class="ac-post">${postcode || ""}</span>
    </li>`;
		})
		.join("");
	autocompleteList.querySelectorAll("li").forEach((li) => {
		li.addEventListener("click", () => selectAutocompleteItem(li));
		li.addEventListener("keydown", (e) => {
			if (e.key === "Enter") selectAutocompleteItem(li);
		});
	});
	autocompleteList.classList.remove("hidden");
}

function selectAutocompleteItem(li) {
	const lat = parseFloat(li.dataset.lat);
	const lon = parseFloat(li.dataset.lon);
	const label = li.dataset.label;
	locationInput.value = label;
	closeAutocomplete();
	setResolvedPos({ lat, lon, label }, false);
	const prefs = loadPrefs();
	prefs.pos = { lat, lon, label };
	savePrefs(prefs);
}

let acFocusIndex = -1;
function onAutocompleteKeydown(e) {
	const items = [...autocompleteList.querySelectorAll("li")];
	if (!items.length) return;
	if (e.key === "ArrowDown") {
		e.preventDefault();
		acFocusIndex = Math.min(acFocusIndex + 1, items.length - 1);
		items[acFocusIndex]?.focus();
	} else if (e.key === "ArrowUp") {
		e.preventDefault();
		acFocusIndex = Math.max(acFocusIndex - 1, 0);
		items[acFocusIndex]?.focus();
	} else if (e.key === "Enter" && acFocusIndex >= 0) {
		e.preventDefault();
		selectAutocompleteItem(items[acFocusIndex]);
	} else if (e.key === "Escape") {
		closeAutocomplete();
	}
}
function closeAutocomplete() {
	autocompleteList.classList.add("hidden");
	autocompleteList.innerHTML = "";
	acFocusIndex = -1;
}

// ── Recherche principale ──────────────────────────────────────
btnSearch.addEventListener("click", search);

async function search() {
	if (!resolvedPos) return;

	const fuel = fuelSelect.value;
	const km = getRadius();
	const freshness = freshnessSelect.value;
	const majField = FUEL_MAJ[fuel];
	const { lat, lon } = resolvedPos;

	savePrefs({ fuel, radius: km, freshness, pos: resolvedPos });
	setLoading(true);
	hideStatus();

	try {
		let freshnessClause = "";
		if (freshness !== "0") {
			const since = new Date(Date.now() - parseInt(freshness, 10) * 86400000)
				.toISOString()
				.slice(0, 10);
			freshnessClause = ` AND ${majField} >= date'${since}'`;
		}

		const where =
			`within_distance(geom, geom'POINT(${lon} ${lat})', ${km}km)` +
			` AND ${fuel} IS NOT NULL` +
			freshnessClause;

		const encodedWhere = encodeURIComponent(where).replace(/%27/gi, "'");
		const url =
			`${GOV_API}` +
			`?where=${encodedWhere}` +
			`&order_by=${encodeURIComponent(`${fuel} ASC`)}` +
			`&limit=50`;

		const res = await fetch(url);
		if (!res.ok) {
			const errBody = await res.json().catch(() => ({}));
			const friendly = HTTP_ERRORS[res.status];
			const detail = errBody.message ? ` (${errBody.message})` : "";
			console.error("[API Error]", res.status, errBody);
			throw new Error(
				friendly
					? `${friendly}${detail}`
					: `Erreur API (${res.status})${detail}`,
			);
		}

		const data = await res.json();
		allStations = (data.results || [])
			.filter((s) => s[fuel] != null)
			.map((s) => {
				const coords = getCoords(s);
				return {
					...s,
					_lat: coords.lat,
					_lon: coords.lon,
					dist: haversine(lat, lon, coords.lat, coords.lon),
				};
			})
			.sort((a, b) => a[fuel] - b[fuel]);

		if (!allStations.length) {
			showStatus(
				`Aucune station trouvée dans ${km} km avec des données de moins de ${freshness} jour(s). ` +
					`Essayez d'élargir le rayon ou la fraîcheur des données.`,
				"info",
			);
			mapSection.classList.add("hidden");
			resultsSection.classList.add("hidden");
			btnShare.classList.add("hidden");
		} else {
			currentFuel = fuel;
			displayedCount = PAGE_SIZE;
			renderList(allStations, fuel, displayedCount);
			renderMap(allStations, fuel, lat, lon, km);
		}
	} catch (err) {
		if (err instanceof TypeError && err.message.includes("fetch")) {
			showStatus(
				"Impossible de contacter le serveur. Vérifiez votre connexion internet.",
				"error",
			);
		} else {
			showStatus(err.message, "error");
		}
	} finally {
		setLoading(false);
	}
}

// ── Partage ───────────────────────────────────────────────────
btnShare.addEventListener("click", shareSearch);

async function shareSearch() {
	if (!resolvedPos) return;
	const params = new URLSearchParams({
		lat: resolvedPos.lat,
		lon: resolvedPos.lon,
		label: resolvedPos.label,
		fuel: fuelSelect.value,
		radius: getRadius(),
		freshness: freshnessSelect.value,
	});
	const url = /*${location.origin}${location.pathname}*/ `https://carburant-pacher.maitregeek.eu/?${params.toString()}`;
	const title = "Carburant PaCher";
	const text = `Prix ${FUELS[fuelSelect.value]} autour de ${resolvedPos.label} — Carburant PaCher`;

	if (navigator.share) {
		try {
			await navigator.share({ title, text, url });
		} catch (e) {
			if (e.name !== "AbortError") showStatus("Partage annulé.", "info");
		}
		return;
	}
	try {
		await navigator.clipboard.writeText(url);
		showShareToast("🔗 Lien copié !");
	} catch {
		const ta = document.createElement("textarea");
		ta.value = url;
		ta.style.cssText = "position:fixed;opacity:0";
		document.body.appendChild(ta);
		ta.select();
		document.execCommand("copy");
		document.body.removeChild(ta);
		showShareToast("🔗 Lien copié !");
	}
}

function showShareToast(msg) {
	const toast = document.createElement("div");
	toast.className = "share-toast";
	toast.textContent = msg;
	document.body.appendChild(toast);
	toast.getBoundingClientRect();
	toast.classList.add("visible");
	setTimeout(() => {
		toast.classList.remove("visible");
		setTimeout(() => toast.remove(), 300);
	}, 2000);
}

// ── Focus station sur la map ──────────────────────────────────
function focusStationOnMap(stationId) {
	const entry = markers.find((m) => String(m.stationId) === String(stationId));
	if (!entry) return;

	markers.forEach((m) => {
		m.leafletMarker.setStyle(m.defaultStyle);
		m.leafletMarker.setRadius(m.defaultRadius);
	});
	entry.leafletMarker.setStyle({
		color: "#fff",
		weight: 2.5,
		fillColor: entry.defaultStyle.fillColor,
		fillOpacity: 1,
	});
	entry.leafletMarker.setRadius(entry.defaultRadius + 3);

	document.querySelectorAll(".station-card").forEach((el) => {
		el.classList.remove("card-active");
	});
	document
		.querySelector(`.station-card[data-id="${stationId}"]`)
		?.classList.add("card-active");
	activeMarkerId = stationId;

	mapSection.scrollIntoView({ behavior: "smooth", block: "start" });
	setTimeout(() => {
		map.invalidateSize();
		if (window.innerWidth < 640) {
			map.setView([entry.lat, entry.lon], Math.max(map.getZoom(), 14));
			entry.bindPopup();
		} else {
			map.flyTo([entry.lat, entry.lon], Math.max(map.getZoom(), 14), {
				animate: true,
				duration: 0.5,
			});
			setTimeout(() => entry.bindPopup(), 550);
		}
	}, 350);
}

// ── Délégation clics liste ────────────────────────────────────
stationList.addEventListener("click", (e) => {
	if (e.target.closest(".nav-btn")) return;
	const card = e.target.closest(".station-card");
	if (card) focusStationOnMap(card.dataset.id);
});
stationList.addEventListener("keydown", (e) => {
	if (e.key !== "Enter") return;
	const card = e.target.closest(".station-card");
	if (card) focusStationOnMap(card.dataset.id);
});

// ── Rendu liste ───────────────────────────────────────────────
function renderList(stations, fuel, count) {
	btnShare.classList.remove("hidden");

	const prices = stations.map((s) => parseFloat(s[fuel]));
	const min = prices[0];
	const max = prices[prices.length - 1];
	const range = max - min || 1;
	const slice = stations.slice(0, count);

	resultsCount.textContent = `${stations.length} station${stations.length > 1 ? "s" : ""}`;

	const fragment = document.createDocumentFragment();

	slice.forEach((s, i) => {
		const price = parseFloat(s[fuel]);
		const ratio = (price - min) / range;
		const priceClass =
			ratio < 0.33 ? "price-good" : ratio < 0.66 ? "price-ok" : "price-bad";
		const dateStr = formatDataDate(s[FUEL_MAJ[fuel]]);
		const ruptureType = s[FUEL_RUPTURE[fuel]];

		const card = document.createElement("div");
		card.className = `station-card glass${i === 0 ? " rank-1" : ""}`;
		card.setAttribute("role", "listitem");
		card.dataset.id = String(s.id);
		card.tabIndex = 0;
		card.innerHTML = `
      <div class="station-info">
        <div class="station-name">${s.adresse || "Station"}</div>
        <div class="station-ville">${s.ville || ""}</div>
        <div class="tags-row">
          ${i === 0 ? '<span class="tag tag-best">🏆 Moins cher</span>' : ""}
          ${ruptureType ? `<span class="tag tag-rupture">⚠️ ${ruptureType === "T" ? "Rupture temp." : "Rupture déf."}</span>` : ""}
          <span class="tag tag-dist">📍 ${s.dist.toFixed(1)} km</span>
          ${dateStr ? `<span class="tag tag-date">🕐 ${dateStr}</span>` : ""}
        </div>
      </div>
      <div class="station-right">
        <div class="price-block">
          <span class="price-badge ${priceClass}">${price.toFixed(3)}</span>
          <span class="price-unit">€/L</span>
        </div>
        <div class="nav-buttons">
          <a class="nav-btn" href="https://waze.com/ul?ll=${s._lat},${s._lon}&navigate=yes" target="_blank" rel="noopener">Waze</a>
          <a class="nav-btn" href="https://maps.apple.com/?daddr=${s._lat},${s._lon}" target="_blank" rel="noopener">Apple</a>
          <a class="nav-btn" href="https://www.google.com/maps/dir/?api=1&destination=${s._lat},${s._lon}" target="_blank" rel="noopener">Maps</a>
        </div>
      </div>`;
		fragment.appendChild(card);
	});

	// Bouton "Afficher plus"
	const btnMore = document.getElementById("btn-load-more");
	if (btnMore) btnMore.remove();

	if (count < stations.length) {
		const remaining = stations.length - count;
		const btn = document.createElement("button");
		btn.id = "btn-load-more";
		btn.className = "btn-load-more";
		btn.textContent = `Afficher ${Math.min(PAGE_SIZE, remaining)} de plus (${remaining} restantes)`;
		btn.addEventListener("click", () => {
			displayedCount += PAGE_SIZE;
			renderList(allStations, currentFuel, displayedCount);
		});
		fragment.appendChild(btn);
	}

	stationList.innerHTML = "";
	stationList.appendChild(fragment);
	resultsSection.classList.remove("hidden");
}

// ── Rendu map ─────────────────────────────────────────────────
function renderMap(stations, fuel, userLat, userLon, km) {
	mapSection.classList.remove("hidden");

	if (!map) {
		const isMobile = window.innerWidth < 640;

		map = L.map("map", {
			zoomControl: true,
			preferCanvas: true,
			fadeAnimation: !isMobile,
			zoomAnimation: !isMobile,
			markerZoomAnimation: !isMobile,
		}).setView([userLat, userLon], 12);

		L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
			attribution: '© <a href="https://openstreetmap.org">OpenStreetMap</a>',
			maxZoom: 19,
			updateWhenZooming: !isMobile,
			updateWhenIdle: isMobile,
			keepBuffer: isMobile ? 1 : 2,
		}).addTo(map);
	} else {
		map.setView([userLat, userLon], 12);
		markers.forEach((m) => {
			map.removeLayer(m.leafletMarker);
		});
		markers = [];
		if (radiusCircle) {
			map.removeLayer(radiusCircle);
			radiusCircle = null;
		}
		if (userMarker) {
			map.removeLayer(userMarker);
			userMarker = null;
		}
	}

	radiusCircle = L.circle([userLat, userLon], {
		radius: km * 1000,
		color: "#3b82f6",
		weight: 1.5,
		fillOpacity: 0.04,
	}).addTo(map);

	userMarker = L.circleMarker([userLat, userLon], {
		radius: 6,
		color: "#fff",
		fillColor: "#3b82f6",
		fillOpacity: 1,
		weight: 2,
	})
		.addTo(map)
		.bindPopup("📍 Vous êtes ici");

	stations.forEach((s, i) => {
		const isBest = i === 0;
		const color = isBest ? "#06b6d4" : "#3b82f6";
		const radius = isBest ? 10 : 7;
		const price = parseFloat(s[fuel]);
		const dateStr = formatDataDate(s[FUEL_MAJ[fuel]]);

		const defaultStyle = {
			color: isBest ? "#fff" : color,
			weight: isBest ? 2 : 1,
			fillColor: color,
			fillOpacity: 0.9,
		};

		const leafletMarker = L.circleMarker([s._lat, s._lon], {
			radius,
			...defaultStyle,
		}).addTo(map);

		// Popup créée une seule fois, seulement au premier clic
		let popupBound = false;

		leafletMarker.on("click", () => {
			markers.forEach((m) => {
				m.leafletMarker.setStyle(m.defaultStyle);
				m.leafletMarker.setRadius(m.defaultRadius);
			});
			leafletMarker.setStyle({
				color: "#fff",
				weight: 2.5,
				fillColor: defaultStyle.fillColor,
				fillOpacity: 1,
			});
			leafletMarker.setRadius(radius + 3);

			if (!popupBound) {
				leafletMarker.bindPopup(`
        <b>${price.toFixed(3)} €/L</b><br>
        ${s.adresse || ""}<br>
        ${s.dist.toFixed(1)} km
        ${dateStr ? `<br><small>🕐 ${dateStr}</small>` : ""}
      `);
				popupBound = true;
			}
			leafletMarker.openPopup();

			document.querySelectorAll(".station-card").forEach((el) => {
				el.classList.remove("card-active");
			});
			const card = document.querySelector(`.station-card[data-id="${s.id}"]`);
			card?.classList.add("card-active");
			card?.scrollIntoView({ behavior: "smooth", block: "nearest" });
			activeMarkerId = s.id;
		});

		markers.push({
			leafletMarker,
			stationId: String(s.id),
			lat: s._lat,
			lon: s._lon,
			defaultStyle,
			defaultRadius: radius,
			// Référence pour le focusStationOnMap
			bindPopup() {
				if (!popupBound) {
					leafletMarker.bindPopup(`
          <b>${price.toFixed(3)} €/L</b><br>
          ${s.adresse || ""}<br>
          ${s.dist.toFixed(1)} km
          ${dateStr ? `<br><small>🕐 ${dateStr}</small>` : ""}
        `);
					popupBound = true;
				}
				leafletMarker.openPopup();
			},
		});
	});
}

// ── Utils ─────────────────────────────────────────────────────
function haversine(lat1, lon1, lat2, lon2) {
	const R = 6371;
	const dLat = ((lat2 - lat1) * Math.PI) / 180;
	const dLon = ((lon2 - lon1) * Math.PI) / 180;
	const a =
		Math.sin(dLat / 2) ** 2 +
		Math.cos((lat1 * Math.PI) / 180) *
			Math.cos((lat2 * Math.PI) / 180) *
			Math.sin(dLon / 2) ** 2;
	return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatDataDate(raw) {
	if (!raw) return null;
	const d = new Date(raw);
	if (Number.isNaN(d.getTime())) return null;
	const diff = Math.floor((Date.now() - d) / 86400000);
	if (diff === 0) return "aujourd'hui";
	if (diff === 1) return "hier";
	return `il y a ${diff} j`;
}

function setLoading(state) {
	btnSearch.disabled = state;
	btnLabel.textContent = state ? "Recherche…" : "Rechercher";
	btnSpinner.classList.toggle("hidden", !state);
}

function showStatus(msg, type = "info") {
	statusMsg.textContent = msg;
	statusMsg.className = `status-msg ${type}`;
	statusMsg.classList.remove("hidden");
}

function hideStatus() {
	statusMsg.classList.add("hidden");
}

function debounce(fn, ms) {
	let t;
	return (...args) => {
		clearTimeout(t);
		t = setTimeout(() => fn(...args), ms);
	};
}
